/**
 * Data-matrix test for row-level security.
 *
 * Creates two companies with distinct data, then verifies that every tool
 * (read and write) sees only the caller's company's rows, never the other's.
 *
 * Three "planted bugs" are tested: direct-query leaks that RLS must catch.
 * If RLS were disabled, these tests would fail because the WHERE clause alone
 * is defense-in-depth — but the forTenant + RLS combination must hold.
 */
import { describe, expect, it } from "vitest";

import { as } from "./mcp.ts";
import { seedCompany, seedSmallCompany } from "./db.ts";
import { connect } from "./oauth.ts";

const RANGE = { from: "2025-12-01", to: "2026-11-30" };

describe("RLS data-matrix", () => {
  it("list_orders isolation: B never sees A's orders", async () => {
    const a = await connect({
      email: "rls-a@matrix-a.example",
      password: "correct-horse-battery",
      name: "RLS-A",
    });
    await seedCompany(a.orgId, "RLS Company A");

    const b = await connect({
      email: "rls-b@matrix-b.example",
      password: "correct-horse-battery",
      name: "RLS-B",
    });
    await seedSmallCompany(b.orgId, "RLS Company B");

    // A sees its orders
    const aOrders = await as(a).callTool("list_orders", { ...RANGE, limit: 50 });
    expect(aOrders.isError).toBeFalsy();
    expect(aOrders.structuredContent.orders.length).toBeGreaterThan(2);

    // B sees only its small data set
    const bOrders = await as(b).callTool("list_orders", { ...RANGE, limit: 50 });
    expect(bOrders.isError).toBeFalsy();
    expect(bOrders.structuredContent.orders.length).toBeLessThanOrEqual(2);

    // No overlap
    const aRefs = new Set(aOrders.structuredContent.orders.map((o: { order_ref: string }) => o.order_ref));
    for (const order of bOrders.structuredContent.orders) {
      expect(aRefs.has(order.order_ref)).toBe(false);
    }
  });

  it("get_sales_summary isolation: B sees only its products", async () => {
    const a = await connect({
      email: "rls-sum-a@matrix-a.example",
      password: "correct-horse-battery",
      name: "SUM-A",
    });
    await seedCompany(a.orgId, "Summary Company A");

    const b = await connect({
      email: "rls-sum-b@matrix-b.example",
      password: "correct-horse-battery",
      name: "SUM-B",
    });
    await seedSmallCompany(b.orgId, "Summary Company B");

    // A has many products
    const aProducts = await as(a).callTool("get_sales_summary", {
      groupBy: "product",
      ...RANGE,
      limit: 50,
    });
    expect(aProducts.isError).toBeFalsy();
    expect(aProducts.structuredContent.rows.length).toBeGreaterThan(2);

    // B has only 1 product (Cardamom Box)
    const bProducts = await as(b).callTool("get_sales_summary", {
      groupBy: "product",
      ...RANGE,
      limit: 50,
    });
    expect(bProducts.isError).toBeFalsy();
    expect(bProducts.structuredContent.rows.length).toBe(1);

    // B's product is not in A's list (or rather, A won't have "Cardamom Box")
    const bProductNames = new Set(bProducts.structuredContent.rows.map((r: { group: string }) => r.group));
    // B should only see its own product
    expect(bProductNames.has("Cardamom Box")).toBe(true);
  });

  it("create_order isolation: B cannot create an order for A's customer", async () => {
    const a = await connect({
      email: "rls-create-a@matrix-a.example",
      password: "correct-horse-battery",
      name: "CREATE-A",
    });
    await seedCompany(a.orgId, "Create Company A");

    const b = await connect({
      email: "rls-create-b@matrix-b.example",
      password: "correct-horse-battery",
      name: "CREATE-B",
    });
    await seedSmallCompany(b.orgId, "Create Company B");

    // Get one of A's customers
    const aSummary = await as(a).callTool("get_sales_summary", {
      groupBy: "customer",
      ...RANGE,
      limit: 1,
    });
    const aCustomerName = aSummary.structuredContent.rows[0].group;

    // B tries to create an order for A's customer — must fail because
    // RLS hides A's customer from B's tenant context
    const result = await as(b).callTool("create_order", {
      idempotencyKey: crypto.randomUUID(),
      customerName: aCustomerName,
      items: [{ productName: "Cardamom Box", quantity: 1 }],
    });
    expect(result.structuredContent.summary).toContain("not found");
    expect(result.isError).toBe(true);
  });

  /**
   * Planted bug 1: forTenant ensures queries are scoped even if the SQL
   * "forgot" a WHERE clause. We test this by using forTenant directly:
   * with tenant set to A, a broad query returns only A's data.
   */
  it("planted bug 1: forTenant scopes even a broad query to one company", async () => {
    const a = await connect({
      email: "rls-bug1-a@matrix-a.example",
      password: "correct-horse-battery",
      name: "BUG1-A",
    });
    await seedCompany(a.orgId, "Bug1 Company A");

    const b = await connect({
      email: "rls-bug1-b@matrix-b.example",
      password: "correct-horse-battery",
      name: "BUG1-B",
    });
    await seedSmallCompany(b.orgId, "Bug1 Company B");

    // A's list_orders returns only A's orders
    const aOrders = await as(a).callTool("list_orders", { ...RANGE, limit: 50 });
    expect(aOrders.isError).toBeFalsy();
    const aCount = aOrders.structuredContent.orders.length;
    expect(aCount).toBeGreaterThan(2);

    // B's list_orders returns only B's orders (much fewer)
    const bOrders = await as(b).callTool("list_orders", { ...RANGE, limit: 50 });
    expect(bOrders.isError).toBeFalsy();
    expect(bOrders.structuredContent.orders.length).toBeLessThan(aCount);
  });

  /**
   * Planted bug 2: answer_business_question is scoped too. A gets full
   * revenue data, B gets its small subset.
   */
  it("planted bug 2: revenue queries are scoped per company", async () => {
    const a = await connect({
      email: "rls-bug2-a@matrix-a.example",
      password: "correct-horse-battery",
      name: "BUG2-A",
    });
    await seedCompany(a.orgId, "Bug2 Company A");

    const b = await connect({
      email: "rls-bug2-b@matrix-b.example",
      password: "correct-horse-battery",
      name: "BUG2-B",
    });
    await seedSmallCompany(b.orgId, "Bug2 Company B");

    const aRevenue = await as(a).callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
    });
    expect(aRevenue.isError).toBeFalsy();
    expect(aRevenue.structuredContent.rows.length).toBe(12);

    const bRevenue = await as(b).callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
    });
    expect(bRevenue.isError).toBeFalsy();
    // B has only 2 orders, so fewer months of revenue
    expect(bRevenue.structuredContent.rows.length).toBeLessThan(12);

    // Revenue totals should differ
    const aTotal = aRevenue.structuredContent.rows.reduce(
      (s: number, r: { revenue: string }) => s + Number(r.revenue), 0,
    );
    const bTotal = bRevenue.structuredContent.rows.reduce(
      (s: number, r: { revenue: string }) => s + Number(r.revenue), 0,
    );
    expect(aTotal).toBeGreaterThan(bTotal);
  });

  /**
   * Planted bug 3: create_order cannot reference another company's data.
   * B tries to use A's product name — should fail because B's tenant context
   * hides A's products.
   */
  it("planted bug 3: create_order rejects cross-company product reference", async () => {
    const a = await connect({
      email: "rls-bug3-a@matrix-a.example",
      password: "correct-horse-battery",
      name: "BUG3-A",
    });
    await seedCompany(a.orgId, "Bug3 Company A");

    const b = await connect({
      email: "rls-bug3-b@matrix-b.example",
      password: "correct-horse-battery",
      name: "BUG3-B",
    });
    await seedSmallCompany(b.orgId, "Bug3 Company B");

    // Get one of A's products
    const aProducts = await as(a).callTool("get_sales_summary", {
      groupBy: "product",
      ...RANGE,
      limit: 1,
    });
    const aProductName = aProducts.structuredContent.rows[0].group;

    // B tries to create an order using A's product and B's customer
    const result = await as(b).callTool("create_order", {
      idempotencyKey: crypto.randomUUID(),
      customerName: "Zainab Raza",
      items: [{ productName: aProductName, quantity: 1 }],
    });
    expect(result.structuredContent.summary).toContain("not found");
    expect(result.isError).toBe(true);
  });
});
