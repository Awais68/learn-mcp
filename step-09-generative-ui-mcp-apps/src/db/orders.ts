/**
 * list_orders: cursor-based pagination over a company's orders.
 *
 * Keyset pagination (WHERE (ordered_on, order_id) < ($cursor_date, $cursor_id))
 * is stable under inserts — unlike OFFSET, the second page never repeats a row
 * or skips one that was added between requests.
 */
import { z } from "zod";

import { checkDateRange, isoDate } from "./validation.ts";
import type { RequestDatabase, DatabaseRow } from "./client.ts";

const PAID = "o.status IN ('paid', 'shipped')";

export const listOrdersInput = z
  .strictObject({
    from: isoDate
      .default("2025-12-01")
      .describe("First day to include (YYYY-MM-DD)."),
    to: isoDate
      .default("2026-11-30")
      .describe("Last day to include (YYYY-MM-DD)."),
    status: z
      .enum(["paid", "shipped", "cancelled", "all"])
      .default("all")
      .describe("Filter by order status, or 'all' for every status."),
    customer: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe("Filter by customer name (case-insensitive substring match)."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(20)
      .describe("How many orders to return, 1 to 50."),
    cursor: z
      .string()
      .optional()
      .describe(
        "Opaque cursor from a previous response's `nextCursor`. " +
          "Omit for the first page.",
      ),
  })
  .superRefine((val, ctx) => checkDateRange(val, ctx));

export type ListOrdersInput = z.infer<typeof listOrdersInput>;

export const orderRowSchema = z.object({
  order_ref: z.string(),
  customer: z.string(),
  ordered_on: z.string(),
  status: z.string(),
  total: z.string(),
  item_count: z.number(),
});

export const listOrdersOutput = z.object({
  orders: z.array(orderRowSchema),
  count: z.number().int().nonnegative(),
  nextCursor: z.string().nullable().describe("Pass as `cursor` to fetch the next page, or null if this is the last page."),
  summary: z.string(),
});

export type ListOrdersOutput = z.infer<typeof listOrdersOutput>;

function decodeCursor(cursor: string): { date: string; id: string } | null {
  try {
    const decoded = atob(cursor);
    const [date, id] = decoded.split("|");
    if (!date || !id) return null;
    return { date, id };
  } catch {
    return null;
  }
}

function encodeCursor(date: string, id: string): string {
  return btoa(`${date}|${id}`);
}

export async function listOrders(
  db: RequestDatabase,
  orgId: string,
  input: ListOrdersInput,
): Promise<ListOrdersOutput> {
  const { from, to, status, customer, limit, cursor } = input;

  const params: unknown[] = [orgId, from, to];
  const conditions: string[] = [
    "o.org_id = $1",
    "o.ordered_on BETWEEN $2 AND $3",
  ];

  if (status !== "all") {
    params.push(status);
    conditions.push(`o.status = $${params.length}`);
  }

  if (customer) {
    params.push(`%${customer}%`);
    conditions.push(`c.name ILIKE $${params.length}`);
  }

  if (cursor) {
    const decoded = decodeCursor(cursor);
    if (decoded) {
      params.push(decoded.date, decoded.id);
      conditions.push(
        `(o.ordered_on, o.order_id) < ($${params.length - 1}, $${params.length})`,
      );
    }
  }

  params.push(limit + 1);

  const sql = `
    SELECT o.order_ref,
           c.name AS customer,
           to_char(o.ordered_on, 'YYYY-MM-DD') AS ordered_on,
           o.status,
           COALESCE(SUM(oi.quantity * oi.unit_price), 0)::numeric(14,2)::text AS total,
           COUNT(oi.order_line_no)::int AS item_count,
           o.order_id
      FROM orders o
      JOIN customers c
        ON c.org_id = o.org_id AND c.customer_id = o.customer_id
      LEFT JOIN order_items oi
        ON oi.org_id = o.org_id AND oi.order_id = o.order_id
     WHERE ${conditions.join("\n       AND ")}
     GROUP BY o.org_id, o.order_id, o.order_ref, c.name, o.ordered_on, o.status
     ORDER BY o.ordered_on DESC, o.order_id DESC
     LIMIT $${params.length}`;

  const result = await db.query<DatabaseRow>(sql, params);
  const hasMore = result.rows.length > limit;
  const rows = hasMore ? result.rows.slice(0, limit) : result.rows;

  let nextCursor: string | null = null;
  if (hasMore && rows.length > 0) {
    const last = rows[rows.length - 1]!;
    nextCursor = encodeCursor(
      String(last.ordered_on),
      String(last.order_id),
    );
  }

  const orders = rows.map((r) => ({
    order_ref: String(r.order_ref),
    customer: String(r.customer),
    ordered_on: String(r.ordered_on),
    status: String(r.status),
    total: String(r.total),
    item_count: Number(r.item_count),
  }));

  const noun = orders.length === 1 ? "order" : "orders";
  const more = hasMore ? " (more available)" : "";
  const summary =
    orders.length === 0
      ? "No orders matched the filters."
      : `${orders.length} ${noun}${more}.`;

  return { orders, count: orders.length, nextCursor, summary };
}
