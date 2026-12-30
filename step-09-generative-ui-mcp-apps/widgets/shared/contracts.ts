import { z } from 'zod';

export const MAX_RESULT_BYTES = 32_768;
export const MAX_ROWS = 50;
const label = z.string().min(1).max(200);
const money = z.string().regex(/^\d{1,14}\.\d{2}$/);
export const ordersSchema = z.strictObject({
  kind: z.literal('orders'),
  nextCursor: z.string().nullable().optional(),
  rows: z.array(z.strictObject({ id: label, customer: label, date: z.iso.date(), total: money })).max(MAX_ROWS),
});
export const salesSchema = z.strictObject({
  kind: z.literal('sales'),
  truncated: z.boolean().optional(),
  groupBy: z.enum(['month', 'product', 'customer']).optional(),
  rows: z.array(z.strictObject({ label, total: money })).max(50),
});
export const formSchema = z.strictObject({
  kind: z.literal('order-form'),
  customers: z.array(z.strictObject({ id: z.string().max(200), name: label })).max(MAX_ROWS).optional(),
  products: z.array(z.strictObject({ id: label, name: label, price: money })).max(MAX_ROWS),
});
export const widgetSchema = z.discriminatedUnion('kind', [ordersSchema, salesSchema, formSchema]);
export type WidgetData = z.infer<typeof widgetSchema>;
export type WidgetKind = WidgetData['kind'];

export function checkPayloadSize(value: unknown): void {
  const json = JSON.stringify(value);
  if (!json || new TextEncoder().encode(json).byteLength > MAX_RESULT_BYTES) throw Error('Result exceeds the 32 KiB limit. Ask for a smaller page.');
}
export function parseResult(result: unknown, kind: WidgetKind): WidgetData {
  checkPayloadSize(result);
  const envelope = z.object({ isError: z.boolean().optional(), structuredContent: z.unknown() }).parse(result);
  if (envelope.isError) throw Error('The host reported a tool error. Retry in the conversation.');
  let raw = envelope.structuredContent;
  if (kind === 'orders' && raw && typeof raw === 'object' && !('kind' in raw)) {
    const value = z.object({ orders: z.array(z.object({ order_ref: label, customer: label, ordered_on: z.iso.date(), total: money, status: z.string(), item_count: z.number().int() })).max(MAX_ROWS), nextCursor: z.string().nullable(), summary: z.string(), count: z.number().int() }).parse(raw);
    raw = { kind, nextCursor: value.nextCursor, rows: value.orders.map(row => ({ id: row.order_ref, customer: row.customer, date: row.ordered_on, total: row.total })) };
  }
  if (kind === 'sales' && raw && typeof raw === 'object' && !('kind' in raw)) {
    const value = z.object({ groupBy: z.enum(['month', 'product', 'customer']), truncated: z.boolean(), rows: z.array(z.object({ group: label, revenue: money, orderCount: z.number().int(), unitsSold: z.number().int() })).max(MAX_ROWS), period: z.object({ from: z.iso.date(), to: z.iso.date() }), summary: z.string(), rowCount: z.number().int() }).parse(raw);
    raw = { kind, groupBy: value.groupBy, truncated: value.truncated, rows: value.rows.map(row => ({ label: row.group, total: row.revenue })) };
  }
  const data = widgetSchema.parse(raw);
  if (data.kind !== kind) throw Error('Unexpected widget result type.');
  return data;
}

// Phase 03 contract only. Existing server tools deliberately do not use this yet.
export function fallbackResult(value: unknown) {
  const data = widgetSchema.parse(value);
  const lines = data.kind === 'orders'
    ? data.rows.map(row => `${row.id}: ${row.customer}, ${row.date}, USD ${row.total}`)
    : data.kind === 'sales'
      ? data.rows.map(row => `${row.label}: USD ${row.total}`)
      : data.products.map(row => `${row.id}: ${row.name}, USD ${row.price}`);
  const result = {
    content: [{ type: 'text' as const, text: lines.length ? lines.join('\n') : 'No results. Try different filters.' }],
    structuredContent: data,
  };
  checkPayloadSize(result);
  return result;
}
