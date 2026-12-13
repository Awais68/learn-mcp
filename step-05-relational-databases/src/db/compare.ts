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

import {
  checkDateRange,
  isoDate,
  rowLimit,
} from "./validation.ts";
import {
  resultColumnSchema,
  resultRowSchema,
  runBusinessQuestion,
  type AnswerBusinessQuestionInput,
  type QuestionResult,
  type ResultColumn,
  type ResultRow,
} from "./questions.ts";
import type { RequestDatabase } from "./client.ts";

export const COMPARE_QUESTIONS = [
  "top_products",
  "top_customers",
  "monthly_revenue",
] as const;

export const compareDesignsInput = z
  .object({
    question: z
      .enum(COMPARE_QUESTIONS)
      .describe(
        "The approved question to answer from both designs. Only these " +
          "three have a flat-table equivalent.",
      ),
    from: isoDate.describe("The first day to include, as YYYY-MM-DD."),
    to: isoDate.describe("The last day to include, as YYYY-MM-DD."),
    limit: rowLimit(50, 10).describe(
      "For the two ranking questions, how many of the top rows to compare. " +
        "Defaults to 10.",
    ),
  })
  .superRefine(checkDateRange);

export type CompareDesignsInput = z.infer<typeof compareDesignsInput>;

export const comparisonSideSchema = z.object({
  sql: z.string(),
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

export async function compareDesigns(
  db: RequestDatabase,
  orgId: string,
  input: CompareDesignsInput,
): Promise<CompareDesignsOutput> {
  const normalized = await normalizedSide(db, orgId, input);

  const flat = await flatSide(db, orgId, input, normalized.columns);

  const differences = compareRows(normalized.rows, flat.rows, normalized.columns, input.question);
  const anomalies = await findAnomalies(db, orgId);

  return {
    question: input.question,
    summary:
      `The flat import and the normalized tables disagree on ` +
      `${differences.length} row${differences.length === 1 ? "" : "s"}. ` +
      `The flat table has ${anomalies.length} visible design ` +
      `anomal${anomalies.length === 1 ? "y" : "ies"}: ` +
      "it repeats customer facts, stores several products in one cell, and " +
      "counts lines rather than orders. The normalized design avoids all " +
      "three by keying each fact once.",
    normalized: {
      sql: normalized.sql,
      columns: normalized.columns,
      rows: normalized.rows,
    },
    flat: {
      sql: flat.sql,
      columns: flat.columns,
      rows: flat.rows,
    },
    differences,
    anomalies,
  };
}

type NormalizedSide = Pick<QuestionResult, "sql" | "columns" | "rows">;

async function normalizedSide(
  db: RequestDatabase,
  orgId: string,
  input: CompareDesignsInput,
): Promise<NormalizedSide> {
  const question: AnswerBusinessQuestionInput =
    input.question === "monthly_revenue"
      ? { question: "monthly_revenue", from: input.from, to: input.to }
      : input.question === "top_products"
        ? { question: "top_products", from: input.from, to: input.to, limit: input.limit }
        : { question: "top_customers", from: input.from, to: input.to, limit: input.limit };

  const result = await runBusinessQuestion(db, orgId, question);

  return {
    sql: result.sql,
    columns: result.columns,
    rows: result.rows,
  };
}

async function flatSide(
  db: RequestDatabase,
  orgId: string,
  input: CompareDesignsInput,
  columns: ResultColumn[],
): Promise<NormalizedSide> {
  if (input.question === "monthly_revenue") {
    const sql = `
      SELECT to_char(date_trunc('month', f.ordered_on), 'YYYY-MM') AS month,
             SUM(${FLAT_REVENUE})::numeric(14,2)::text AS revenue,
             COUNT(*)::int AS order_count
        FROM staging.flat_sales f
       WHERE f.org_id = $1
         AND f.ordered_on BETWEEN $2 AND $3
       GROUP BY 1
       ORDER BY 1`;
    const result = await db.query<ResultRow>(sql, [orgId, input.from, input.to]);
    return { sql: sql.trim(), columns, rows: result.rows };
  }

  if (input.question === "top_products") {
    const sql = `
      SELECT btrim(split_part(f.product_cell, ',', 1)) AS product,
             max(f.category_name) AS category,
             SUM(${FLAT_QUANTITY})::int AS units,
             SUM(${FLAT_REVENUE})::numeric(14,2)::text AS revenue
        FROM staging.flat_sales f
       WHERE f.org_id = $1
         AND f.ordered_on BETWEEN $2 AND $3
       GROUP BY 1
       ORDER BY SUM(${FLAT_REVENUE}) DESC, 1
       LIMIT $4`;
    const result = await db.query<ResultRow>(sql, [
      orgId,
      input.from,
      input.to,
      input.limit,
    ]);
    return { sql: sql.trim(), columns, rows: result.rows };
  }

  const sql = `
    SELECT f.customer_name AS customer,
           f.customer_city AS city,
           COUNT(*)::int AS order_count,
           SUM(${FLAT_REVENUE})::numeric(14,2)::text AS revenue
      FROM staging.flat_sales f
     WHERE f.org_id = $1
       AND f.ordered_on BETWEEN $2 AND $3
     GROUP BY f.customer_name, f.customer_city
     ORDER BY SUM(${FLAT_REVENUE}) DESC, f.customer_name
     LIMIT $4`;
  const result = await db.query<ResultRow>(sql, [
    orgId,
    input.from,
    input.to,
    input.limit,
  ]);
  return { sql: sql.trim(), columns, rows: result.rows };
}

/**
 * Compares the first numeric column that is not the key. Revenue is the
 * interesting one for all three questions; a line-count difference is reported
 * as well because it is the visible symptom of the duplicate anomaly.
 */
function compareRows(
  normalized: ResultRow[],
  flat: ResultRow[],
  columns: ResultColumn[],
  question: CompareDesignsInput["question"],
): CompareDesignsOutput["differences"] {
  const keyOf = (row: ResultRow): string => {
    if (question === "monthly_revenue") return String(row.month ?? "");
    if (question === "top_products") return String(row.product ?? "");
    return `${String(row.customer ?? "")} (${String(row.city ?? "")})`;
  };

  const valueOf = (row: ResultRow, key: string): string | number | null =>
    row[key] ?? null;

  const valueKeys = columns
    .map((column) => column.key)
    .filter((key) => key !== "product" && key !== "customer" && key !== "city" && key !== "month");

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
        normalized: left === undefined ? null : keyValue(left, valueKeys[0]),
        flat: right === undefined ? null : keyValue(right, valueKeys[0]),
        reason:
          left === undefined
            ? "The flat import has a row the normalized tables do not."
            : "The normalized tables have a row the flat import does not.",
      });
      continue;
    }

    for (const valueKey of valueKeys) {
      const leftValue = keyValue(left, valueKey);
      const rightValue = keyValue(right, valueKey);
      if (sameValue(leftValue, rightValue)) continue;

      differences.push({
        key: `${key} · ${columns.find((column) => column.key === valueKey)?.label ?? valueKey}`,
        normalized: leftValue,
        flat: rightValue,
        reason:
          valueKey === "order_count"
            ? "The flat table counts order lines; the normalized table counts orders."
            : "The flat table reads only the first value in a packed cell, or repeats a fact that has since changed.",
      });
      break;
    }
  }

  return differences.slice(0, 50);
}

function keyValue(
  row: ResultRow,
  key: string | undefined,
): string | number | null {
  if (key === undefined) return null;
  return row[key] ?? null;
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
