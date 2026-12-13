/**
 * The approved sales questions.
 *
 * Each one is a fixed, parameterised SQL statement. The model chooses a
 * question and supplies dates; it never writes SQL. That keeps the database
 * read-only from the model's point of view while still letting it answer the
 * questions a sales rep actually asks.
 *
 * Money is returned as an exact decimal string (`numeric` cast to text).
 * Counts are cast to `int`, so they arrive as numbers rather than as the
 * strings node-postgres uses for `bigint`.
 */
import { z } from "zod";

import { checkDateRange, isoDate, rowLimit } from "./validation.ts";
import type { RequestDatabase } from "./client.ts";

export const QUESTION_NAMES = [
  "monthly_revenue",
  "top_products",
  "top_customers",
  "revenue_by_category",
  "average_order_value",
  "orders_per_month",
  "customer_order_history",
  "product_sales",
  "customers_by_city",
  "repeat_customers",
] as const;

export type QuestionName = (typeof QUESTION_NAMES)[number];

const rangeShape = { from: isoDate, to: isoDate };

const monthlyRevenueInput = z
  .object({ question: z.literal("monthly_revenue"), ...rangeShape })
  .superRefine(checkDateRange);

const topProductsInput = z
  .object({
    question: z.literal("top_products"),
    ...rangeShape,
    limit: rowLimit(50, 10),
  })
  .superRefine(checkDateRange);

const topCustomersInput = z
  .object({
    question: z.literal("top_customers"),
    ...rangeShape,
    limit: rowLimit(50, 10),
  })
  .superRefine(checkDateRange);

const revenueByCategoryInput = z
  .object({ question: z.literal("revenue_by_category"), ...rangeShape })
  .superRefine(checkDateRange);

const averageOrderValueInput = z
  .object({ question: z.literal("average_order_value"), ...rangeShape })
  .superRefine(checkDateRange);

const ordersPerMonthInput = z.object({
  question: z.literal("orders_per_month"),
  year: z
    .number()
    .int()
    .min(2000)
    .max(2100)
    .describe("The calendar year to count, for example 2025."),
});

const customerOrderHistoryInput = z.object({
  question: z.literal("customer_order_history"),
  email: z
    .string()
    .trim()
    .min(3)
    .max(320)
    .describe(
      "The customer's email address, exactly as it appears on their account. " +
        "Matching ignores case.",
    ),
  limit: rowLimit(50, 10),
});

const productSalesInput = z
  .object({
    question: z.literal("product_sales"),
    productName: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe("The product name, for example \"Atlas Widget\". Matching ignores case."),
    ...rangeShape,
  })
  .superRefine(checkDateRange);

const customersByCityInput = z
  .object({
    question: z.literal("customers_by_city"),
    ...rangeShape,
    limit: rowLimit(50, 10),
  })
  .superRefine(checkDateRange);

const repeatCustomersInput = z
  .object({
    question: z.literal("repeat_customers"),
    ...rangeShape,
    minOrders: z
      .number()
      .int()
      .min(2)
      .max(100)
      .default(2)
      .describe("Only include customers with at least this many orders."),
  })
  .superRefine(checkDateRange);

export const answerBusinessQuestionInput = z.discriminatedUnion("question", [
  monthlyRevenueInput,
  topProductsInput,
  topCustomersInput,
  revenueByCategoryInput,
  averageOrderValueInput,
  ordersPerMonthInput,
  customerOrderHistoryInput,
  productSalesInput,
  customersByCityInput,
  repeatCustomersInput,
]);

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
  sql: z.string().describe("The fixed, parameterised statement that ran."),
  parameters: z
    .record(z.string(), z.union([z.string(), z.number()]))
    .describe("The model-supplied values, never the signed-in company."),
  columns: z.array(resultColumnSchema),
  rows: z.array(resultRowSchema),
  rowCount: z.number().int().nonnegative(),
  truncated: z
    .boolean()
    .describe("True when more rows matched than this result returns."),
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
  switch (input.question) {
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
      const result = await db.query<Record<string, string | number | null>>(sql, [
        orgId,
        input.from,
        input.to,
      ]);
      return buildResult(input.question, sql, input, result.rows, [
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
      const result = await db.query<Record<string, string | number | null>>(sql, [
        orgId,
        input.from,
        input.to,
        input.limit + 1,
      ]);
      const pageResult = page(result.rows, input.limit);
      return buildResult(
        input.question,
        sql,
        input,
        pageResult.rows,
        [
          textColumn("product", "Product"),
          textColumn("category", "Category"),
          integerColumn("units", "Units"),
          moneyColumn("revenue", "Revenue"),
        ],
        pageResult.truncated,
      );
    }

    case "top_customers": {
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
      const result = await db.query<Record<string, string | number | null>>(sql, [
        orgId,
        input.from,
        input.to,
        input.limit + 1,
      ]);
      const pageResult = page(result.rows, input.limit);
      return buildResult(
        input.question,
        sql,
        input,
        pageResult.rows,
        [
          textColumn("customer", "Customer"),
          textColumn("city", "City"),
          integerColumn("order_count", "Orders"),
          moneyColumn("revenue", "Revenue"),
        ],
        pageResult.truncated,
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
         LIMIT 51`;
      const result = await db.query<Record<string, string | number | null>>(sql, [
        orgId,
        input.from,
        input.to,
      ]);
      const pageResult = page(result.rows, 50);
      return buildResult(
        input.question,
        sql,
        input,
        pageResult.rows,
        [
          textColumn("category", "Category"),
          integerColumn("units", "Units"),
          moneyColumn("revenue", "Revenue"),
        ],
        pageResult.truncated,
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
      const result = await db.query<Record<string, string | number | null>>(sql, [
        orgId,
        input.from,
        input.to,
      ]);
      return buildResult(input.question, sql, input, result.rows, [
        integerColumn("order_count", "Orders"),
        moneyColumn("revenue", "Revenue"),
        moneyColumn("average_order_value", "Average order value"),
      ]);
    }

    case "orders_per_month": {
      const sql = `
        SELECT EXTRACT(MONTH FROM o.ordered_on)::int AS month,
               COUNT(*)::int AS order_count
          FROM orders o
         WHERE o.org_id = $1
           AND EXTRACT(YEAR FROM o.ordered_on) = $2
           AND ${PAID}
         GROUP BY 1
         ORDER BY 1`;
      const result = await db.query<Record<string, string | number | null>>(sql, [
        orgId,
        input.year,
      ]);
      return buildResult(input.question, sql, input, result.rows, [
        integerColumn("month", "Month (1–12)"),
        integerColumn("order_count", "Orders"),
      ]);
    }

    case "customer_order_history": {
      const sql = `
        SELECT to_char(o.ordered_on, 'YYYY-MM-DD') AS ordered_on,
               o.order_ref AS order_id,
               o.status AS status,
               SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS total
          FROM orders o
          JOIN customers c
            ON c.org_id = o.org_id AND c.customer_id = o.customer_id
          JOIN order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE o.org_id = $1
           AND lower(c.email) = lower($2)
           AND ${PAID}
         GROUP BY o.order_id, o.ordered_on, o.order_ref, o.status
         ORDER BY o.ordered_on DESC, o.order_ref DESC
         LIMIT $3`;
      const result = await db.query<Record<string, string | number | null>>(sql, [
        orgId,
        input.email,
        input.limit + 1,
      ]);
      const pageResult = page(result.rows, input.limit);
      return buildResult(
        input.question,
        sql,
        input,
        pageResult.rows,
        [
          dateColumn("ordered_on", "Ordered on"),
          textColumn("order_id", "Order"),
          textColumn("status", "Status"),
          moneyColumn("total", "Total"),
        ],
        pageResult.truncated,
      );
    }

    case "product_sales": {
      const sql = `
        SELECT to_char(date_trunc('month', o.ordered_on), 'YYYY-MM') AS month,
               SUM(oi.quantity)::int AS units,
               SUM(oi.quantity * oi.unit_price)::numeric(14,2)::text AS revenue
          FROM orders o
          JOIN order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
          JOIN products p
            ON p.org_id = oi.org_id AND p.product_id = oi.product_id
         WHERE o.org_id = $1
           AND lower(p.name) = lower($2)
           AND o.ordered_on BETWEEN $3 AND $4
           AND ${PAID}
         GROUP BY 1
         ORDER BY 1`;
      const result = await db.query<Record<string, string | number | null>>(sql, [
        orgId,
        input.productName,
        input.from,
        input.to,
      ]);
      return buildResult(input.question, sql, input, result.rows, [
        monthColumn("month", "Month"),
        integerColumn("units", "Units"),
        moneyColumn("revenue", "Revenue"),
      ]);
    }

    case "customers_by_city": {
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
      const result = await db.query<Record<string, string | number | null>>(sql, [
        orgId,
        input.from,
        input.to,
        input.limit + 1,
      ]);
      const pageResult = page(result.rows, input.limit);
      return buildResult(
        input.question,
        sql,
        input,
        pageResult.rows,
        [
          textColumn("city", "City"),
          integerColumn("customer_count", "Customers"),
          integerColumn("order_count", "Orders"),
          moneyColumn("revenue", "Revenue"),
        ],
        pageResult.truncated,
      );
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
        HAVING COUNT(DISTINCT o.order_id) >= $4
         ORDER BY SUM(oi.quantity * oi.unit_price) DESC, c.name
         LIMIT 51`;
      const result = await db.query<Record<string, string | number | null>>(sql, [
        orgId,
        input.from,
        input.to,
        input.minOrders,
      ]);
      const pageResult = page(result.rows, 50);
      return buildResult(
        input.question,
        sql,
        input,
        pageResult.rows,
        [
          textColumn("customer", "Customer"),
          textColumn("email", "Email"),
          textColumn("city", "City"),
          integerColumn("order_count", "Orders"),
          moneyColumn("revenue", "Revenue"),
        ],
        pageResult.truncated,
      );
    }
  }
}

/** Keeps the repeated output assembly in one place. */
function buildResult(
  question: QuestionName,
  sql: string,
  input: AnswerBusinessQuestionInput,
  rows: ResultRow[],
  columns: ResultColumn[],
  truncated = false,
): QuestionResult {
  const parameters: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === "question" || value === undefined) continue;
    if (typeof value === "string" || typeof value === "number") {
      parameters[key] = value;
    }
  }

  return {
    question,
    sql: sql.trim(),
    parameters,
    columns,
    rows,
    rowCount: rows.length,
    truncated,
  };
}

// The date range helper is shared with `compare_designs`.
