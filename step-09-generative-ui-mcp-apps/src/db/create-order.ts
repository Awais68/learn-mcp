import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { RequestDatabase } from './client.ts';

export const createOrderInput = z.strictObject({
  customerName: z.string().trim().min(1).max(200),
  items: z.array(z.strictObject({ productName: z.string().trim().min(1).max(200), quantity: z.number().int().min(1).max(10_000) })).min(1).max(50),
  idempotencyKey: z.uuid().describe('New UUID per intended order. Reuse the same key and identical arguments after a timeout; never generate a new key for a retry.'),
});
export type CreateOrderInput = z.infer<typeof createOrderInput>;
export const createOrderOutput = z.object({
  orderRef: z.string(), orderId: z.string(), customer: z.string(), itemCount: z.number().int(),
  total: z.string(), summary: z.string(),
});
export type CreateOrderOutput = z.infer<typeof createOrderOutput>;
export class OrderInputError extends Error {}

export async function createOrder(db: RequestDatabase, orgId: string, input: CreateOrderInput, userId: string): Promise<CreateOrderOutput> {
  const { customerName, items, idempotencyKey } = createOrderInput.parse(input);
  // PostgreSQL unique-key contention serializes concurrent retries. The claim,
  // order and response all commit together in the caller's tenant transaction.
  const request = JSON.stringify({ customerName, items });
  const claim = await db.query(`INSERT INTO order_submissions (org_id, user_id, idempotency_key, request)
    VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT DO NOTHING RETURNING idempotency_key`, [orgId, userId, idempotencyKey, request]);
  if (!claim.rows.length) {
    const previous = await db.query(`SELECT response, request = $4::jsonb AS matches FROM order_submissions
      WHERE org_id = $1 AND user_id = $2 AND idempotency_key = $3`, [orgId, userId, idempotencyKey, request]);
    if (previous.rows[0]?.matches !== true) throw new OrderInputError('This submission key was already used for different arguments. Start a new order.');
    return createOrderOutput.parse(previous.rows[0]?.response);
  }
  const customers = await db.query('SELECT customer_id FROM customers WHERE org_id = $1 AND name = $2 LIMIT 2', [orgId, customerName]);
  if (customers.rows.length !== 1) throw new OrderInputError(customers.rows.length ? 'Customer name is ambiguous. Ask an administrator to disambiguate the catalog.' : 'Customer not found. Search customers and use the exact name.');
  const products = await db.query('SELECT product_id, name, list_price::text AS list_price FROM products WHERE org_id = $1 AND name = ANY($2)', [orgId, items.map(item => item.productName)]);
  for (const item of items) {
    const matches = products.rows.filter(row => row.name === item.productName);
    if (matches.length !== 1) throw new OrderInputError(matches.length ? `Product name is ambiguous: ${item.productName}. Ask an administrator to disambiguate the catalog.` : `Product not found: ${item.productName}. Search products and use the exact name.`);
  }
  const orderId = randomUUID();
  const orderRef = `ORD-${new Date().toISOString().slice(0,10).replaceAll('-', '')}-${randomUUID().replaceAll('-', '').toUpperCase()}`;
  await db.query(`INSERT INTO orders (org_id, order_id, order_ref, customer_id, ordered_on, status)
    VALUES ($1, $2, $3, $4, CURRENT_DATE, 'paid')`, [orgId, orderId, orderRef, customers.rows[0]!.customer_id]);
  for (const [index, item] of items.entries()) {
    const product = products.rows.find(row => row.name === item.productName)!;
    // Prices never enter JS arithmetic. PostgreSQL numeric is authoritative.
    await db.query(`INSERT INTO order_items (org_id, order_id, order_line_no, product_id, quantity, unit_price)
      VALUES ($1, $2, $3, $4, $5, $6::numeric)`, [orgId, orderId, index + 1, product.product_id, item.quantity, String(product.list_price)]);
  }
  const totals = await db.query('SELECT SUM(quantity * unit_price)::numeric(20,2)::text AS total FROM order_items WHERE org_id = $1 AND order_id = $2', [orgId, orderId]);
  const total = z.string().regex(/^\d+\.\d{2}$/).parse(totals.rows[0]?.total);
  const result = { orderId, orderRef, customer: customerName, itemCount: items.length, total, summary: `Order ${orderRef} created: ${items.length} item(s), total ${total}.` };
  await db.query('UPDATE order_submissions SET response = $4::jsonb WHERE org_id = $1 AND user_id = $2 AND idempotency_key = $3', [orgId, userId, idempotencyKey, JSON.stringify(result)]);
  return result;
}
