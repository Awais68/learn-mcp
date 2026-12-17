/**
 * `compare_designs`: the same question answered two ways.
 *
 * `staging.flat_sales` is the shape the data arrived in: one row per order,
 * with several products packed into one cell and customer facts repeated.
 * The normalized tables answer the same question correctly, and this tool
 * reports where the two disagree and why. It is read-only; the messy rows are
 * seeded by the migrations, not written by the model.
 */
import { z } from "zod";

import { checkDateRange, isoDate } from "./validation.ts";
import {
  resultColumnSchema,
  resultRowSchema,
  type ResultColumn,
  type ResultRow,
} from "./questions.ts";
import type { RequestDatabase } from "./client.ts";

export const COMPARE_QUESTIONS = [
  "revenue_by_customer",
  "revenue_by_product",
  "revenue_by_category",
  "customer_cities",
] as const;

export type CompareQuestion = (typeof COMPARE_QUESTIONS)[number];

export const compareDesignsInput = z
  .object({
    question: z
      .enum(COMPARE_QUESTIONS)
      .describe(
        "The question to answer from both designs. Only these four have " +
          "a flat-table equivalent that shows meaningful differences.",
      ),
    from: isoDate
      .default("2025-12-01")
      .describe("First day to include (YYYY-MM-DD). Defaults to 2025-12-01."),
    to: isoDate
      .default("2026-11-30")
      .describe("Last day to include (YYYY-MM-DD). Defaults to 2026-11-30."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(25)
      .default(10)
      .describe("How many rows to compare, 1 to 25. Defaults to 10."),
  })
  .superRefine((val, ctx) => checkDateRange(val, ctx));

export type CompareDesignsInput = z.infer<typeof compareDesignsInput>;

export const comparisonSideSchema = z.object({
  columns: z.array(resultColumnSchema),
  rows: z.array(resultRowSchema),
});

export const differenceSchema = z.object({
  key: z.string().describe("The row the two designs disagree about."),
  normalized: z
    .union([z.string(), z.number(), z.null()])
    .describe("The normalized value, or null when the row is missing."),
  flat: z
    .union([z.string(), z.number(), z.null()])
    .describe("The flat-table value, or null when the row is missing."),
  reason: z.string(),
});

export const anomalySchema = z.object({
  type: z.enum(["insert", "update", "delete", "duplicate"]),
  description: z.string(),
});

export const compareDesignsOutput = z.object({
  question: z.enum(COMPARE_QUESTIONS),
  summary: z.string(),
  normalized: comparisonSideSchema,
  flat: comparisonSideSchema,
  differences: z.array(differenceSchema),
  anomalies: z.array(anomalySchema),
});

export type CompareDesignsOutput = z.infer<typeof compareDesignsOutput>;

const FLAT_MONEY = `COALESCE(NULLIF(btrim(split_part(f.unit_price_cell, ',', 1)), '')::numeric(12,2), 0)`;
const FLAT_QUANTITY = `COALESCE(NULLIF(btrim(split_part(f.quantity_cell, ',', 1)), '')::int, 1)`;
const FLAT_REVENUE = `${FLAT_QUANTITY} * ${FLAT_MONEY}`;

type SideResult = {
  columns: ResultColumn[];
  rows: ResultRow[];
};

export async function compareDesigns(
  db: RequestDatabase,
  orgId: string,
  input: CompareDesignsInput,
): Promise<CompareDesignsOutput> {
  const { question, from, to, limit } = input;

  const [normalized, flat] = await Promise.all([
    normalizedSide(db, orgId, question, from, to, limit),
    flatSide(db, orgId, question, from, to, limit),
  ]);

  const differences = compareRows(normalized.rows, flat.rows, normalized.columns, question);
  const anomalies = await findAnomalies(db, orgId);

  return {
    question,
    summary:
      `The flat import and the normalized tables disagree on ` +
      `${differences.length} row${differences.length === 1 ? "" : "s"}. ` +
      `The flat table has ${anomalies.length} visible design ` +
      `anomal${anomalies.length === 1 ? "y" : "ies"}: ` +
      "it repeats customer facts, stores several products in one cell, and " +
      "counts lines rather than orders. The normalized design avoids all " +
      "three by keying each fact once.",
    normalized: { columns: normalized.columns, rows: normalized.rows },
    flat: { columns: flat.columns, rows: flat.rows },
    differences,
    anomalies,
  };
}

async function normalizedSide(
  db: RequestDatabase,
  orgId: string,
  question: CompareQuestion,
  from: string,
  to: string,
  limit: number,
): Promise<SideResult> {
  if (question === "customer_cities") {
    const sql = `
      SELECT c.name AS customer, c.email, c.city
        FROM customers c
       WHERE c.org_id = $1
       ORDER BY c.name
       LIMIT $2`;
    const result = await db.query<ResultRow>(sql, [orgId, limit]);
    return {
      columns: [
        { key: "customer", label: "Customer", type: "text" },
        { key: "email", label: "Email", type: "text" },
        { key: "city", label: "City", type: "text" },
      ],
      rows: result.rows,
    };
  }

  if (question === "revenue_by_customer") {
    const sql = `
      SELECT c.name AS customer,
             COUNT(DISTINCT o.order_id)::int AS order_count,
             SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS revenue
        FROM customers c
        JOIN orders o ON o.org_id = c.org_id AND o.customer_id = c.customer_id
        JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
       WHERE c.org_id = $1
         AND o.ordered_on BETWEEN $2 AND $3
         AND o.status IN ('paid', 'shipped')
       GROUP BY c.customer_id, c.name
       ORDER BY SUM(oi.quantity * oi.unit_price) DESC, c.name
       LIMIT $4`;
    const result = await db.query<ResultRow>(sql, [orgId, from, to, limit]);
    return {
      columns: [
        { key: "customer", label: "Customer", type: "text" },
        { key: "order_count", label: "Orders", type: "integer" },
        { key: "revenue", label: "Revenue", type: "money" },
      ],
      rows: result.rows,
    };
  }

  if (question === "revenue_by_product") {
    const sql = `
      SELECT p.name AS product,
             SUM(oi.quantity)::int AS units,
             SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS revenue
        FROM order_items oi
        JOIN orders o ON o.org_id = oi.org_id AND o.order_id = oi.order_id
        JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
       WHERE o.org_id = $1
         AND o.ordered_on BETWEEN $2 AND $3
         AND o.status IN ('paid', 'shipped')
       GROUP BY p.product_id, p.name
       ORDER BY SUM(oi.quantity * oi.unit_price) DESC, p.name
       LIMIT $4`;
    const result = await db.query<ResultRow>(sql, [orgId, from, to, limit]);
    return {
      columns: [
        { key: "product", label: "Product", type: "text" },
        { key: "units", label: "Units", type: "integer" },
        { key: "revenue", label: "Revenue", type: "money" },
      ],
      rows: result.rows,
    };
  }

  // revenue_by_category
  const sql = `
    SELECT cat.name AS category,
           SUM(oi.quantity)::int AS units,
           SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS revenue
      FROM order_items oi
      JOIN orders o ON o.org_id = oi.org_id AND o.order_id = oi.order_id
      JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
      JOIN categories cat ON cat.org_id = p.org_id AND cat.category_id = p.category_id
     WHERE o.org_id = $1
       AND o.ordered_on BETWEEN $2 AND $3
       AND o.status IN ('paid', 'shipped')
     GROUP BY cat.category_id, cat.name
     ORDER BY SUM(oi.quantity * oi.unit_price) DESC, cat.name
     LIMIT $4`;
  const result = await db.query<ResultRow>(sql, [orgId, from, to, limit]);
  return {
    columns: [
      { key: "category", label: "Category", type: "text" },
      { key: "units", label: "Units", type: "integer" },
      { key: "revenue", label: "Revenue", type: "money" },
    ],
    rows: result.rows,
  };
}

async function flatSide(
  db: RequestDatabase,
  orgId: string,
  question: CompareQuestion,
  from: string,
  to: string,
  limit: number,
): Promise<SideResult> {
  if (question === "customer_cities") {
    const sql = `
      SELECT DISTINCT customer_name AS customer,
                      customer_email AS email,
                      customer_city AS city
        FROM staging.flat_sales
       WHERE org_id = $1
       ORDER BY customer_name, customer_city
       LIMIT $2`;
    const result = await db.query<ResultRow>(sql, [orgId, limit * 2]);
    return {
      columns: [
        { key: "customer", label: "Customer", type: "text" },
        { key: "email", label: "Email", type: "text" },
        { key: "city", label: "City", type: "text" },
      ],
      rows: result.rows.slice(0, limit),
    };
  }

  if (question === "revenue_by_customer") {
    const sql = `
      SELECT f.customer_name AS customer,
             COUNT(*)::int AS order_count,
             SUM(${FLAT_REVENUE})::numeric(14,2)::text AS revenue
        FROM staging.flat_sales f
       WHERE f.org_id = $1
         AND f.ordered_on BETWEEN $2 AND $3
       GROUP BY f.customer_name
       ORDER BY SUM(${FLAT_REVENUE}) DESC, f.customer_name
       LIMIT $4`;
    const result = await db.query<ResultRow>(sql, [orgId, from, to, limit]);
    return {
      columns: [
        { key: "customer", label: "Customer", type: "text" },
        { key: "order_count", label: "Orders", type: "integer" },
        { key: "revenue", label: "Revenue", type: "money" },
      ],
      rows: result.rows,
    };
  }

  if (question === "revenue_by_product") {
    const sql = `
      SELECT btrim(split_part(f.product_cell, ',', 1)) AS product,
             SUM(${FLAT_QUANTITY})::int AS units,
             SUM(${FLAT_REVENUE})::numeric(14,2)::text AS revenue
        FROM staging.flat_sales f
       WHERE f.org_id = $1
         AND f.ordered_on BETWEEN $2 AND $3
       GROUP BY 1
       ORDER BY SUM(${FLAT_REVENUE}) DESC, 1
       LIMIT $4`;
    const result = await db.query<ResultRow>(sql, [orgId, from, to, limit]);
    return {
      columns: [
        { key: "product", label: "Product", type: "text" },
        { key: "units", label: "Units", type: "integer" },
        { key: "revenue", label: "Revenue", type: "money" },
      ],
      rows: result.rows,
    };
  }

  // revenue_by_category
  const sql = `
    SELECT f.category_name AS category,
           SUM(${FLAT_QUANTITY})::int AS units,
           SUM(${FLAT_REVENUE})::numeric(14,2)::text AS revenue
      FROM staging.flat_sales f
     WHERE f.org_id = $1
       AND f.ordered_on BETWEEN $2 AND $3
     GROUP BY f.category_name
     ORDER BY SUM(${FLAT_REVENUE}) DESC, f.category_name
     LIMIT $4`;
  const result = await db.query<ResultRow>(sql, [orgId, from, to, limit]);
  return {
    columns: [
      { key: "category", label: "Category", type: "text" },
      { key: "units", label: "Units", type: "integer" },
      { key: "revenue", label: "Revenue", type: "money" },
    ],
    rows: result.rows,
  };
}

function compareRows(
  normalized: ResultRow[],
  flat: ResultRow[],
  columns: ResultColumn[],
  question: CompareQuestion,
): CompareDesignsOutput["differences"] {
  const keyOf = (row: ResultRow): string => {
    if (question === "customer_cities") return `${String(row.customer ?? "")} <${String(row.email ?? "")}>`;
    if (question === "revenue_by_customer") return String(row.customer ?? "");
    if (question === "revenue_by_product") return String(row.product ?? "");
    return String(row.category ?? "");
  };

  const valueKeys = columns
    .map((c) => c.key)
    .filter((k) =>
      k !== "customer" && k !== "email" && k !== "product" && k !== "category",
    );

  const normalizedByKey = new Map<string, ResultRow>();
  for (const row of normalized) normalizedByKey.set(keyOf(row), row);

  const flatByKey = new Map<string, ResultRow>();
  for (const row of flat) flatByKey.set(keyOf(row), row);

  const keys = new Set([...normalizedByKey.keys(), ...flatByKey.keys()]);
  const differences: CompareDesignsOutput["differences"] = [];

  for (const key of keys) {
    const left = normalizedByKey.get(key);
    const right = flatByKey.get(key);

    if (left === undefined || right === undefined) {
      differences.push({
        key,
        normalized: left === undefined ? null : firstValue(left, valueKeys),
        flat: right === undefined ? null : firstValue(right, valueKeys),
        reason:
          left === undefined
            ? "The flat import has a row the normalized tables do not."
            : "The normalized tables have a row the flat import does not.",
      });
      continue;
    }

    for (const vk of valueKeys) {
      const lv = left[vk] ?? null;
      const rv = right[vk] ?? null;
      if (sameValue(lv, rv)) continue;

      const label = columns.find((c) => c.key === vk)?.label ?? vk;
      differences.push({
        key: `${key} · ${label}`,
        normalized: lv,
        flat: rv,
        reason:
          vk === "order_count"
            ? "The flat table counts order lines; the normalized table counts orders."
            : vk === "city"
              ? "The flat table has this customer with more than one city across rows."
              : "The flat table reads only the first value in a packed cell, or repeats a fact that has since changed.",
      });
      break;
    }
  }

  return differences.slice(0, 50);
}

function firstValue(
  row: ResultRow,
  keys: string[],
): string | number | null {
  const k = keys[0];
  if (k === undefined) return null;
  return row[k] ?? null;
}

function sameValue(
  left: string | number | null,
  right: string | number | null,
): boolean {
  if (left === null || right === null) return left === right;
  if (typeof left === "number" || typeof right === "number") {
    return Math.abs(Number(left) - Number(right)) < 0.005;
  }
  return left === right;
}

async function findAnomalies(
  db: RequestDatabase,
  orgId: string,
): Promise<CompareDesignsOutput["anomalies"]> {
  const [multiValue, cities, prices, duplicates, singletons] = await Promise.all([
    db.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
         FROM staging.flat_sales
        WHERE org_id = $1
          AND (product_cell LIKE '%,%' OR quantity_cell LIKE '%,%' OR unit_price_cell LIKE '%,%')`,
      [orgId],
    ),
    db.query<{ customer_email: string; count: number }>(
      `SELECT customer_email, COUNT(DISTINCT customer_city)::int AS count
         FROM staging.flat_sales
        WHERE org_id = $1
        GROUP BY customer_email
       HAVING COUNT(DISTINCT customer_city) > 1
        ORDER BY customer_email`,
      [orgId],
    ),
    db.query<{ product_cell: string; count: number }>(
      `SELECT btrim(split_part(product_cell, ',', 1)) AS product_cell,
              COUNT(DISTINCT btrim(split_part(unit_price_cell, ',', 1)))::int AS count
         FROM staging.flat_sales
        WHERE org_id = $1
        GROUP BY 1
       HAVING COUNT(DISTINCT btrim(split_part(unit_price_cell, ',', 1))) > 1
        ORDER BY 1`,
      [orgId],
    ),
    db.query<{ order_ref: string; product_cell: string; count: number }>(
      `SELECT order_ref, btrim(split_part(product_cell, ',', 1)) AS product_cell, COUNT(*)::int AS count
         FROM staging.flat_sales
        WHERE org_id = $1
        GROUP BY order_ref, 2
       HAVING COUNT(*) > 1
        ORDER BY order_ref, 2`,
      [orgId],
    ),
    db.query<{ customer_email: string; count: number }>(
      `SELECT customer_email, COUNT(*)::int AS count
         FROM staging.flat_sales
        WHERE org_id = $1
        GROUP BY customer_email
       HAVING COUNT(*) = 1
        ORDER BY customer_email`,
      [orgId],
    ),
  ]);

  const anomalies: CompareDesignsOutput["anomalies"] = [];

  if ((multiValue.rows[0]?.count ?? 0) > 0) {
    anomalies.push({
      type: "insert",
      description:
        `${multiValue.rows[0]?.count} flat rows pack more than one product ` +
        "into a cell, so inserting a product means editing that cell (and " +
        "its matching quantity and price) instead of adding a row.",
    });
  }

  if (cities.rows.length > 0) {
    anomalies.push({
      type: "update",
      description:
        `The same customer appears with more than one city ` +
        `(${cities.rows.map((row) => row.customer_email).join(", ")}), so ` +
        "changing an address means finding and editing every copied row.",
    });
  }

  if (prices.rows.length > 0) {
    anomalies.push({
      type: "update",
      description:
        `A product has more than one recorded unit price ` +
        `(${prices.rows.map((row) => row.product_cell).join(", ")}), so the ` +
        "flat table cannot say which price is current without editing rows.",
    });
  }

  if (duplicates.rows.length > 0) {
    anomalies.push({
      type: "duplicate",
      description:
        `There are repeated order lines ` +
        `(${duplicates.rows
          .map((row) => `${row.order_ref}/${row.product_cell}`)
          .join(", ")}), so summing the flat table double-counts revenue.`,
    });
  }

  if (singletons.rows.length > 0) {
    anomalies.push({
      type: "delete",
      description:
        `Some customers have only one flat row ` +
        `(${singletons.rows.map((row) => row.customer_email).join(", ")}). ` +
        "Deleting that order also deletes the only copy of the customer and " +
        "their city; the normalized design keeps the customer independently.",
    });
  }

  return anomalies;
}
