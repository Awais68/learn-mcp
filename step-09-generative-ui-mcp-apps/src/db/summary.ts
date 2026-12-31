/**
 * get_sales_summary: aggregate sales grouped by month, product or customer.
 */
import { z } from "zod";

import { checkDateRange, isoDate } from "./validation.ts";
import type { RequestDatabase, DatabaseRow } from "./client.ts";

const PAID = "o.status IN ('paid', 'shipped')";

const GROUP_BY_OPTIONS = ["month", "product", "customer"] as const;

export const getSalesSummaryInput = z
  .strictObject({
    groupBy: z
      .enum(GROUP_BY_OPTIONS)
      .describe("How to group: 'month' for time series, 'product' for top products, 'customer' for top customers."),
    from: isoDate
      .default("2025-12-01")
      .describe("First day to include (YYYY-MM-DD)."),
    to: isoDate
      .default("2026-11-30")
      .describe("Last day to include (YYYY-MM-DD)."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(10)
      .describe("How many groups to return, 1 to 50."),
  })
  .superRefine((val, ctx) => checkDateRange(val, ctx));

export type GetSalesSummaryInput = z.infer<typeof getSalesSummaryInput>;

export const summaryRowSchema = z.object({
  group: z.string().describe("The group label: a YYYY-MM month, product name, or customer name."),
  orderCount: z.number().int(),
  unitsSold: z.number().int(),
  revenue: z.string().describe("Exact decimal total."),
});

export const getSalesSummaryOutput = z.object({
  groupBy: z.enum(GROUP_BY_OPTIONS),
  period: z.object({ from: z.string(), to: z.string() }),
  rows: z.array(summaryRowSchema),
  rowCount: z.number().int().nonnegative(),
  truncated: z.boolean(),
  summary: z.string(),
});

export type GetSalesSummaryOutput = z.infer<typeof getSalesSummaryOutput>;

export async function getSalesSummary(
  db: RequestDatabase,
  orgId: string,
  input: GetSalesSummaryInput,
): Promise<GetSalesSummaryOutput> {
  const { groupBy, from, to, limit } = input;
  const period = { from, to };

  let sql: string;

  switch (groupBy) {
    case "month":
      sql = `
        SELECT to_char(date_trunc('month', o.ordered_on), 'YYYY-MM') AS "group",
               COUNT(DISTINCT o.order_id)::int AS order_count,
               COALESCE(SUM(oi.quantity), 0)::int AS units_sold,
               COALESCE(SUM(oi.quantity * oi.unit_price), 0)::numeric(14,2)::text AS revenue
          FROM orders o
          JOIN order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE o.org_id = $1
           AND o.ordered_on BETWEEN $2 AND $3
           AND ${PAID}
         GROUP BY 1
         ORDER BY 1
         LIMIT $4`;
      break;

    case "product":
      sql = `
        SELECT p.name AS "group",
               COUNT(DISTINCT o.order_id)::int AS order_count,
               COALESCE(SUM(oi.quantity), 0)::int AS units_sold,
               COALESCE(SUM(oi.quantity * oi.unit_price), 0)::numeric(14,2)::text AS revenue
          FROM order_items oi
          JOIN orders o
            ON o.org_id = oi.org_id AND o.order_id = oi.order_id
          JOIN products p
            ON p.org_id = oi.org_id AND p.product_id = oi.product_id
         WHERE o.org_id = $1
           AND o.ordered_on BETWEEN $2 AND $3
           AND ${PAID}
         GROUP BY p.product_id, p.name
         ORDER BY SUM(oi.quantity * oi.unit_price) DESC, p.name
         LIMIT $4`;
      break;

    case "customer":
      sql = `
        SELECT c.name AS "group",
               COUNT(DISTINCT o.order_id)::int AS order_count,
               COALESCE(SUM(oi.quantity), 0)::int AS units_sold,
               COALESCE(SUM(oi.quantity * oi.unit_price), 0)::numeric(14,2)::text AS revenue
          FROM orders o
          JOIN customers c
            ON c.org_id = o.org_id AND c.customer_id = o.customer_id
          JOIN order_items oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE o.org_id = $1
           AND o.ordered_on BETWEEN $2 AND $3
           AND ${PAID}
         GROUP BY c.customer_id, c.name
         ORDER BY SUM(oi.quantity * oi.unit_price) DESC, c.name
         LIMIT $4`;
      break;
  }

  const result = await db.query<DatabaseRow>(sql, [orgId, from, to, limit + 1]);
  const hasMore = result.rows.length > limit;
  const rows = (hasMore ? result.rows.slice(0, limit) : result.rows).map((r) => ({
    group: String(r.group),
    orderCount: Number(r.order_count),
    unitsSold: Number(r.units_sold),
    revenue: String(r.revenue),
  }));

  const noun = rows.length === 1 ? "group" : "groups";
  const more = hasMore ? " (more available)" : "";
  const summary =
    rows.length === 0
      ? `No sales data for ${from} to ${to}.`
      : `${rows.length} ${noun} by ${groupBy}${more} for ${from} to ${to}.`;

  return {
    groupBy,
    period,
    rows,
    rowCount: rows.length,
    truncated: hasMore,
    summary,
  };
}
