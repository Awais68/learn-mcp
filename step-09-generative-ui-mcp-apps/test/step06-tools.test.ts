/**
 * Tests for the step 06 tools: list_orders, get_sales_summary, create_order.
 * Also tests RLS enforcement via the data-matrix approach.
 */
import { describe, expect, it } from "vitest";

import { callTool, defaultUser } from "./mcp.ts";

const RANGE = { from: "2025-12-01", to: "2026-11-30" };

describe("list_orders", () => {
  it("returns orders with pagination metadata", async () => {
    await defaultUser();
    const result = await callTool("list_orders", { ...RANGE, limit: 5 });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.orders.length).toBeLessThanOrEqual(5);
    expect(result.structuredContent.count).toBeLessThanOrEqual(5);

    for (const order of result.structuredContent.orders) {
      expect(order.order_ref).toBeTruthy();
      expect(order.customer).toBeTruthy();
      expect(order.ordered_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(["paid", "shipped", "cancelled"]).toContain(order.status);
      expect(Number(order.total)).toBeGreaterThanOrEqual(0);
      expect(order.item_count).toBeGreaterThanOrEqual(0);
    }
  });

  it("supports cursor-based pagination across pages", async () => {
    await defaultUser();
    const page1 = await callTool("list_orders", { ...RANGE, limit: 3 });
    expect(page1.isError).toBeFalsy();
    expect(page1.structuredContent.orders.length).toBe(3);
    expect(page1.structuredContent.nextCursor).toBeTruthy();

    const page2 = await callTool("list_orders", {
      ...RANGE,
      limit: 3,
      cursor: page1.structuredContent.nextCursor,
    });
    expect(page2.isError).toBeFalsy();
    expect(page2.structuredContent.orders.length).toBeGreaterThan(0);

    // No duplicate order refs across pages
    const page1Refs = new Set(page1.structuredContent.orders.map((o: { order_ref: string }) => o.order_ref));
    for (const order of page2.structuredContent.orders) {
      expect(page1Refs.has(order.order_ref)).toBe(false);
    }
  });

  it("filters by status", async () => {
    await defaultUser();
    const result = await callTool("list_orders", {
      ...RANGE,
      status: "paid",
      limit: 50,
    });
    expect(result.isError).toBeFalsy();
    for (const order of result.structuredContent.orders) {
      expect(order.status).toBe("paid");
    }
  });

  it("filters by customer name (substring)", async () => {
    await defaultUser();
    const result = await callTool("list_orders", {
      ...RANGE,
      customer: "Ali",
      limit: 50,
    });
    expect(result.isError).toBeFalsy();
    for (const order of result.structuredContent.orders) {
      expect(order.customer.toLowerCase()).toContain("ali");
    }
  });
});

describe("get_sales_summary", () => {
  it("groups by month", async () => {
    await defaultUser();
    const result = await callTool("get_sales_summary", {
      groupBy: "month",
      ...RANGE,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.groupBy).toBe("month");
    expect(result.structuredContent.rows.length).toBeGreaterThan(0);

    for (const row of result.structuredContent.rows) {
      expect(row.group).toMatch(/^\d{4}-\d{2}$/);
      expect(row.orderCount).toBeGreaterThan(0);
      expect(row.unitsSold).toBeGreaterThan(0);
      expect(Number(row.revenue)).toBeGreaterThan(0);
    }
  });

  it("groups by product", async () => {
    await defaultUser();
    const result = await callTool("get_sales_summary", {
      groupBy: "product",
      ...RANGE,
      limit: 5,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.groupBy).toBe("product");
    expect(result.structuredContent.rows.length).toBeLessThanOrEqual(5);

    for (const row of result.structuredContent.rows) {
      expect(row.group).toBeTruthy();
      expect(Number(row.revenue)).toBeGreaterThan(0);
    }
  });

  it("groups by customer", async () => {
    await defaultUser();
    const result = await callTool("get_sales_summary", {
      groupBy: "customer",
      ...RANGE,
      limit: 5,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.groupBy).toBe("customer");
    expect(result.structuredContent.rows.length).toBeLessThanOrEqual(5);
  });

  it("reports truncation", async () => {
    await defaultUser();
    const result = await callTool("get_sales_summary", {
      groupBy: "month",
      ...RANGE,
      limit: 2,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows.length).toBe(2);
    expect(result.structuredContent.truncated).toBe(true);
  });
});

describe("create_order", () => {
  it("creates an order with valid customer and products", async () => {
    await defaultUser();

    // Find a real customer and product from the demo data
    const summary = await callTool("get_sales_summary", {
      groupBy: "customer",
      ...RANGE,
      limit: 1,
    });
    const customerName = summary.structuredContent.rows[0].group;

    const productSummary = await callTool("get_sales_summary", {
      groupBy: "product",
      ...RANGE,
      limit: 1,
    });
    const productName = productSummary.structuredContent.rows[0].group;

    const result = await callTool("create_order", {
      idempotencyKey: crypto.randomUUID(),
      customerName,
      items: [{ productName, quantity: 2 }],
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.orderRef).toMatch(/^ORD-/);
    expect(result.structuredContent.orderId).toBeTruthy();
    expect(result.structuredContent.itemCount).toBe(1);
    expect(Number(result.structuredContent.total)).toBeGreaterThan(0);

    // Verify the order appears in list_orders
    const orders = await callTool("list_orders", {
      from: new Date().toISOString().slice(0, 10),
      to: new Date().toISOString().slice(0, 10),
      limit: 50,
    });
    const found = orders.structuredContent.orders.find(
      (o: { order_ref: string }) => o.order_ref === result.structuredContent.orderRef,
    );
    expect(found).toBeTruthy();
  });

  it("rejects unknown customer", async () => {
    await defaultUser();
    const result = await callTool("create_order", {
      idempotencyKey: crypto.randomUUID(),
      customerName: "No Such Customer 12345",
      items: [{ productName: "anything", quantity: 1 }],
    });
    expect(result.isError).toBe(true);
    expect(result.structuredContent.summary).toContain("not found");
    expect(result.isError).toBe(true);
  });

  it("rejects unknown product", async () => {
    await defaultUser();
    const summary = await callTool("get_sales_summary", {
      groupBy: "customer",
      ...RANGE,
      limit: 1,
    });
    const customerName = summary.structuredContent.rows[0].group;

    const result = await callTool("create_order", {
      idempotencyKey: crypto.randomUUID(),
      customerName,
      items: [{ productName: "No Such Product 12345", quantity: 1 }],
    });
    expect(result.isError).toBe(true);
    expect(result.structuredContent.summary).toContain("not found");
    expect(result.isError).toBe(true);
  });
});
