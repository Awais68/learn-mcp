/**
 * The ten approved sales questions.
 *
 * Each one is a fixed, parameterised SQL statement. The model chooses a
 * question and supplies dates and a limit; it never writes SQL. That keeps the
 * database read-only from the model's point of view while still letting it
 * answer the questions a sales rep actually asks.
 *
 * Money is returned as an exact decimal string (`numeric` cast to text).
 * Counts are cast to `int`, so they arrive as numbers rather than as the
 * strings node-postgres uses for `bigint`.
 */
import { z } from "zod";

import { checkDateRange, isoDate } from "./validation.ts";
import type { RequestDatabase } from "./client.ts";

export const QUESTION_NAMES = [
  "monthly_revenue",
  "top_products",
  "best_customers",
  "revenue_by_category",
  "revenue_by_city",
  "average_order_value",
  "repeat_customers",
  "new_customers_by_month",
  "largest_orders",
  "slow_moving_products",
] as const;

export type QuestionName = (typeof QUESTION_NAMES)[number];

const DEFAULT_FROM = "2025-12-01";
const DEFAULT_TO = "2026-11-30";

export const answerBusinessQuestionInput = z
  .object({
    question: z.enum(QUESTION_NAMES).describe(
      "One of the ten approved questions. If the rep's question does not " +
        "match any of these, say so rather than guessing.",
    ),
    from: isoDate
      .default(DEFAULT_FROM)
      .describe(
        "First day to include (YYYY-MM-DD). Defaults to 2025-12-01. " +
          "The sample data covers 2025-12-01 to 2026-11-30, so pass " +
          "explicit dates for questions like \"last month\".",
      ),
    to: isoDate
      .default(DEFAULT_TO)
      .describe(
        "Last day to include (YYYY-MM-DD). Defaults to 2026-11-30.",
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(25)
      .default(10)
      .describe("How many rows to return, 1 to 25. Defaults to 10."),
  })
  .superRefine((val, ctx) => checkDateRange(val, ctx));

export type AnswerBusinessQuestionInput = z.infer<
  typeof answerBusinessQuestionInput
>;

export const resultColumnSchema = z.object({
  key: z.string().describe("The field name in each row."),
  label: z.string().describe("A human label for a table header."),
  type: z.enum(["text", "integer", "money", "date", "month"]),
});

export const resultRowSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.null()]),
);

export const answerBusinessQuestionOutput = z.object({
  question: z.enum(QUESTION_NAMES),
  period: z.object({
    from: z.string(),
    to: z.string(),
  }).describe("The inclusive date range that was queried."),
  columns: z.array(resultColumnSchema),
  rows: z.array(resultRowSchema),
  rowCount: z.number().int().nonnegative(),
  truncated: z
    .boolean()
    .describe("True when more rows matched than this result returns."),
  summary: z.string().describe("A one-line plain-language summary."),
});

export type ResultColumn = z.infer<typeof resultColumnSchema>;
export type ResultRow = z.infer<typeof resultRowSchema>;
export type QuestionResult = z.infer<typeof answerBusinessQuestionOutput>;

const moneyColumn = (key: string, label: string): ResultColumn => ({
  key,
  label,
  type: "money",
});
const integerColumn = (key: string, label: string): ResultColumn => ({
  key,
  label,
  type: "integer",
});
const textColumn = (key: string, label: string): ResultColumn => ({
  key,
  label,
  type: "text",
});
const dateColumn = (key: string, label: string): ResultColumn => ({
  key,
  label,
  type: "date",
});
const monthColumn = (key: string, label: string): ResultColumn => ({
  key,
  label,
  type: "month",
});

const PAID = "o.status IN ('paid', 'shipped')";

function page<T>(rows: T[], limit: number): { rows: T[]; truncated: boolean } {
  return { rows: rows.slice(0, limit), truncated: rows.length > limit };
}

/** Runs one approved question and returns exactly the tool's output shape. */
export async function runBusinessQuestion(
  db: RequestDatabase,
  orgId: string,
  input: AnswerBusinessQuestionInput,
): Promise<QuestionResult> {
  const { question, from, to, limit } = input;
  const period = { from, to };

  switch (question) {
    case "monthly_revenue": {
      const sql = `
        SELECT to_char(date_trunc('month', o.ordered_on), 'YYYY-MM') AS month,
               SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS revenue,
               COUNT(DISTINCT o.order_id)::int AS order_count
          FROM orders o
          JOIN order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE o.org_id = $1
           AND o.ordered_on BETWEEN $2 AND $3
           AND ${PAID}
         GROUP BY 1
         ORDER BY 1`;
      const result = await db.query<ResultRow>(sql, [orgId, from, to]);
      return buildResult(question, period, result.rows, [
        monthColumn("month", "Month"),
        moneyColumn("revenue", "Revenue"),
        integerColumn("order_count", "Orders"),
      ]);
    }

    case "top_products": {
      const sql = `
        SELECT p.name AS product,
               c.name AS category,
               SUM(oi.quantity)::int AS units,
               SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS revenue
          FROM order_items oi
          JOIN orders o
            ON o.org_id = oi.org_id AND o.order_id = oi.order_id
          JOIN products p
            ON p.org_id = oi.org_id AND p.product_id = oi.product_id
          JOIN categories c
            ON c.org_id = p.org_id AND c.category_id = p.category_id
         WHERE o.org_id = $1
           AND o.ordered_on BETWEEN $2 AND $3
           AND ${PAID}
         GROUP BY p.product_id, p.name, c.name
         ORDER BY SUM(oi.quantity * oi.unit_price) DESC, p.name
         LIMIT $4`;
      const result = await db.query<ResultRow>(sql, [orgId, from, to, limit + 1]);
      const p = page(result.rows, limit);
      return buildResult(
        question, period, p.rows,
        [
          textColumn("product", "Product"),
          textColumn("category", "Category"),
          integerColumn("units", "Units"),
          moneyColumn("revenue", "Revenue"),
        ],
        p.truncated,
      );
    }

    case "best_customers": {
      const sql = `
        SELECT c.name AS customer,
               c.city AS city,
               COUNT(DISTINCT o.order_id)::int AS order_count,
               SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS revenue
          FROM orders o
          JOIN customers c
            ON c.org_id = o.org_id AND c.customer_id = o.customer_id
          JOIN order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE o.org_id = $1
           AND o.ordered_on BETWEEN $2 AND $3
           AND ${PAID}
         GROUP BY c.customer_id, c.name, c.city
         ORDER BY SUM(oi.quantity * oi.unit_price) DESC, c.name
         LIMIT $4`;
      const result = await db.query<ResultRow>(sql, [orgId, from, to, limit + 1]);
      const p = page(result.rows, limit);
      return buildResult(
        question, period, p.rows,
        [
          textColumn("customer", "Customer"),
          textColumn("city", "City"),
          integerColumn("order_count", "Orders"),
          moneyColumn("revenue", "Revenue"),
        ],
        p.truncated,
      );
    }

    case "revenue_by_category": {
      const sql = `
        SELECT c.name AS category,
               SUM(oi.quantity)::int AS units,
               SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS revenue
          FROM order_items oi
          JOIN orders o
            ON o.org_id = oi.org_id AND o.order_id = oi.order_id
          JOIN products p
            ON p.org_id = oi.org_id AND p.product_id = oi.product_id
          JOIN categories c
            ON c.org_id = p.org_id AND c.category_id = p.category_id
         WHERE o.org_id = $1
           AND o.ordered_on BETWEEN $2 AND $3
           AND ${PAID}
         GROUP BY c.category_id, c.name
         ORDER BY SUM(oi.quantity * oi.unit_price) DESC, c.name
         LIMIT $4`;
      const result = await db.query<ResultRow>(sql, [orgId, from, to, limit + 1]);
      const p = page(result.rows, limit);
      return buildResult(
        question, period, p.rows,
        [
          textColumn("category", "Category"),
          integerColumn("units", "Units"),
          moneyColumn("revenue", "Revenue"),
        ],
        p.truncated,
      );
    }

    case "revenue_by_city": {
      const sql = `
        SELECT c.city AS city,
               COUNT(DISTINCT c.customer_id)::int AS customer_count,
               COUNT(DISTINCT o.order_id)::int AS order_count,
               SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS revenue
          FROM customers c
          JOIN orders o
            ON o.org_id = c.org_id AND o.customer_id = c.customer_id
          JOIN order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE c.org_id = $1
           AND o.ordered_on BETWEEN $2 AND $3
           AND ${PAID}
         GROUP BY c.city
         ORDER BY SUM(oi.quantity * oi.unit_price) DESC, c.city
         LIMIT $4`;
      const result = await db.query<ResultRow>(sql, [orgId, from, to, limit + 1]);
      const p = page(result.rows, limit);
      return buildResult(
        question, period, p.rows,
        [
          textColumn("city", "City"),
          integerColumn("customer_count", "Customers"),
          integerColumn("order_count", "Orders"),
          moneyColumn("revenue", "Revenue"),
        ],
        p.truncated,
      );
    }

    case "average_order_value": {
      const sql = `
        WITH order_totals AS (
          SELECT o.org_id, o.order_id,
                 SUM(oi.quantity * oi.unit_price) AS total
            FROM orders o
            JOIN order_items oi
              ON oi.org_id = o.org_id AND oi.order_id = o.order_id
           WHERE o.org_id = $1
             AND o.ordered_on BETWEEN $2 AND $3
             AND ${PAID}
           GROUP BY o.org_id, o.order_id
        )
        SELECT COUNT(*)::int AS order_count,
               COALESCE(SUM(total), 0)::numeric(14,2)::text AS revenue,
               COALESCE(ROUND(AVG(total), 2), 0)::numeric(14,2)::text
                 AS average_order_value
          FROM order_totals`;
      const result = await db.query<ResultRow>(sql, [orgId, from, to]);
      return buildResult(question, period, result.rows, [
        integerColumn("order_count", "Orders"),
        moneyColumn("revenue", "Revenue"),
        moneyColumn("average_order_value", "Average order value"),
      ]);
    }

    case "repeat_customers": {
      const sql = `
        SELECT c.name AS customer,
               c.email AS email,
               c.city AS city,
               COUNT(DISTINCT o.order_id)::int AS order_count,
               SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS revenue
          FROM customers c
          JOIN orders o
            ON o.org_id = c.org_id AND o.customer_id = c.customer_id
          JOIN order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE c.org_id = $1
           AND o.ordered_on BETWEEN $2 AND $3
           AND ${PAID}
         GROUP BY c.customer_id, c.name, c.email, c.city
        HAVING COUNT(DISTINCT o.order_id) >= 2
         ORDER BY COUNT(DISTINCT o.order_id) DESC,
                  SUM(oi.quantity * oi.unit_price) DESC, c.name
         LIMIT $4`;
      const result = await db.query<ResultRow>(sql, [orgId, from, to, limit + 1]);
      const p = page(result.rows, limit);
      return buildResult(
        question, period, p.rows,
        [
          textColumn("customer", "Customer"),
          textColumn("email", "Email"),
          textColumn("city", "City"),
          integerColumn("order_count", "Orders"),
          moneyColumn("revenue", "Revenue"),
        ],
        p.truncated,
      );
    }

    case "new_customers_by_month": {
      const sql = `
        SELECT to_char(first_order, 'YYYY-MM') AS month,
               COUNT(*)::int AS new_customers
          FROM (
            SELECT c.customer_id,
                   MIN(o.ordered_on) AS first_order
              FROM customers c
              JOIN orders o
                ON o.org_id = c.org_id AND o.customer_id = c.customer_id
             WHERE c.org_id = $1
               AND ${PAID.replace(/o\./g, "o.")}
             GROUP BY c.customer_id
          ) sub
         WHERE first_order BETWEEN $2 AND $3
         GROUP BY 1
         ORDER BY 1`;
      const result = await db.query<ResultRow>(sql, [orgId, from, to]);
      return buildResult(question, period, result.rows, [
        monthColumn("month", "Month"),
        integerColumn("new_customers", "New customers"),
      ]);
    }

    case "largest_orders": {
      const sql = `
        SELECT o.order_ref AS order_ref,
               c.name AS customer,
               to_char(o.ordered_on, 'YYYY-MM-DD') AS ordered_on,
               SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS total
          FROM orders o
          JOIN customers c
            ON c.org_id = o.org_id AND c.customer_id = o.customer_id
          JOIN order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE o.org_id = $1
           AND o.ordered_on BETWEEN $2 AND $3
           AND ${PAID}
         GROUP BY o.order_id, o.order_ref, c.name, o.ordered_on
         ORDER BY SUM(oi.quantity * oi.unit_price) DESC, o.order_ref
         LIMIT $4`;
      const result = await db.query<ResultRow>(sql, [orgId, from, to, limit + 1]);
      const p = page(result.rows, limit);
      return buildResult(
        question, period, p.rows,
        [
          textColumn("order_ref", "Order"),
          textColumn("customer", "Customer"),
          dateColumn("ordered_on", "Date"),
          moneyColumn("total", "Total"),
        ],
        p.truncated,
      );
    }

    case "slow_moving_products": {
      const sql = `
        SELECT p.name AS product,
               cat.name AS category,
               COALESCE(agg.units, 0)::int AS units,
               COALESCE(agg.revenue, 0)::numeric(14,2)::text AS revenue
          FROM products p
          JOIN categories cat
            ON cat.org_id = p.org_id AND cat.category_id = p.category_id
          LEFT JOIN (
            SELECT oi.org_id, oi.product_id,
                   SUM(oi.quantity) AS units,
                   SUM(oi.quantity * oi.unit_price) AS revenue
              FROM order_items oi
              JOIN orders o
                ON o.org_id = oi.org_id AND o.order_id = oi.order_id
             WHERE o.org_id = $1
               AND o.ordered_on BETWEEN $2 AND $3
               AND ${PAID}
             GROUP BY oi.org_id, oi.product_id
          ) agg ON agg.org_id = p.org_id AND agg.product_id = p.product_id
         WHERE p.org_id = $1
         ORDER BY COALESCE(agg.revenue, 0) ASC, p.name
         LIMIT $4`;
      const result = await db.query<ResultRow>(sql, [orgId, from, to, limit + 1]);
      const p = page(result.rows, limit);
      return buildResult(
        question, period, p.rows,
        [
          textColumn("product", "Product"),
          textColumn("category", "Category"),
          integerColumn("units", "Units"),
          moneyColumn("revenue", "Revenue"),
        ],
        p.truncated,
      );
    }
  }
}

function buildResult(
  question: QuestionName,
  period: { from: string; to: string },
  rows: ResultRow[],
  columns: ResultColumn[],
  truncated = false,
): QuestionResult {
  const count = rows.length;
  const noun = count === 1 ? "row" : "rows";
  const more = truncated ? " (more available)" : "";
  const summary = count === 0
    ? `No data matched ${question} for ${period.from} to ${period.to}.`
    : `${question}: ${count} ${noun}${more} for ${period.from} to ${period.to}.`;

  return {
    question,
    period,
    columns,
    rows,
    rowCount: count,
    truncated,
    summary,
  };
}
