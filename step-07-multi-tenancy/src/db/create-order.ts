/**
 * create_order: insert an order and its items in a single transaction.
 *
 * The order_id and order_ref are generated server-side. Every FK (customer,
 * product) is validated inside the transaction. If anything fails the whole
 * transaction rolls back and the caller gets a clear error.
 */
import { z } from "zod";
import { randomUUID } from "node:crypto";

import type { RequestDatabase, DatabaseRow } from "./client.ts";

const orderItemInput = z.object({
  productName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe("Exact product name as it appears in the catalog."),
  quantity: z
    .number()
    .int()
    .min(1)
    .max(10_000)
    .describe("How many units to order."),
});

export const createOrderInput = z.object({
  customerName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe("Exact customer name. Must already exist in the company's customer list."),
  items: z
    .array(orderItemInput)
    .min(1)
    .max(50)
    .describe("One or more line items. Each product must exist in the company's catalog."),
});

export type CreateOrderInput = z.infer<typeof createOrderInput>;

export const createOrderOutput = z.object({
  orderRef: z.string(),
  orderId: z.string(),
  customer: z.string(),
  itemCount: z.number().int(),
  total: z.string().describe("Order total as an exact decimal."),
  summary: z.string(),
});

export type CreateOrderOutput = z.infer<typeof createOrderOutput>;

function generateOrderRef(): string {
  const now = new Date();
  const date = now.toISOString().slice(0, 10).replace(/-/g, "");
  const rand = randomUUID().slice(0, 6).toUpperCase();
  return `ORD-${date}-${rand}`;
}

export async function createOrder(
  db: RequestDatabase,
  orgId: string,
  input: CreateOrderInput,
): Promise<CreateOrderOutput> {
  const { customerName, items } = input;
  const orderId = randomUUID();
  const orderRef = generateOrderRef();

  // The caller (forTenant) has already begun a transaction and set the
  // tenant context. This function runs inside that transaction.

  // Resolve customer
  const customerResult = await db.query<DatabaseRow>(
      `SELECT customer_id FROM customers
        WHERE org_id = $1 AND name = $2
        LIMIT 1`,
      [orgId, customerName],
    );
    if (customerResult.rows.length === 0) {
      return {
        orderRef: "",
        orderId: "",
        customer: customerName,
        itemCount: 0,
        total: "0.00",
        summary: `Customer "${customerName}" not found. Check the exact name.`,
      };
    }
    const customerId = String(customerResult.rows[0]!.customer_id);

    // Resolve all products and their list prices
    const productNames = items.map((i) => i.productName);
    const productResult = await db.query<DatabaseRow>(
      `SELECT product_id, name, list_price
         FROM products
        WHERE org_id = $1 AND name = ANY($2)`,
      [orgId, productNames],
    );

    const productMap = new Map<string, { productId: string; listPrice: number }>();
    for (const row of productResult.rows) {
      productMap.set(String(row.name), {
        productId: String(row.product_id),
        listPrice: Number(row.list_price),
      });
    }

    const missing = productNames.filter((n) => !productMap.has(n));
    if (missing.length > 0) {
      return {
        orderRef: "",
        orderId: "",
        customer: customerName,
        itemCount: 0,
        total: "0.00",
        summary: `Product(s) not found: ${missing.join(", ")}. Check exact names.`,
      };
    }

    // Insert the order
    await db.query(
      `INSERT INTO orders (org_id, order_id, order_ref, customer_id, ordered_on, status)
       VALUES ($1, $2, $3, $4, CURRENT_DATE, 'paid')`,
      [orgId, orderId, orderRef, customerId],
    );

    // Insert line items
    let total = 0;
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const product = productMap.get(item.productName)!;
      const lineTotal = item.quantity * product.listPrice;
      total += lineTotal;

      await db.query(
        `INSERT INTO order_items (org_id, order_id, order_line_no, product_id, quantity, unit_price)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [orgId, orderId, i + 1, product.productId, item.quantity, product.listPrice],
      );
    }

  const totalStr = total.toFixed(2);
  return {
    orderRef,
    orderId,
    customer: customerName,
    itemCount: items.length,
    total: totalStr,
    summary: `Order ${orderRef} created: ${items.length} item(s), total ${totalStr}.`,
  };
}
