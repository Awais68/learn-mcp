import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { RequestDatabase } from "../../src/db/client.ts";
import { as } from "../mcp.ts";
import { connect } from "../oauth.ts";
import { seedCompany, seedSmallCompany } from "../db.ts";

const RANGE = { from: "2025-12-01", to: "2026-11-30" };

describe("tenant boundary across shared and dedicated routes", () => {
  it("blocks cross-company identifiers in both directions and relies on RLS without WHERE", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const shared = await connect({
      email: `shared-${suffix}@tenancy.example`,
      password: "correct-horse-battery",
      name: "Shared tenant",
    });
    const dedicated = await connect({
      email: `enterprise-${suffix}@tenancy.example`,
      password: "correct-horse-battery",
      name: "Enterprise tenant",
    });
    await seedCompany(shared.orgId, "Shared customer data");
    await seedSmallCompany(dedicated.orgId, "Dedicated customer data");

    await env.AUTH_DB.prepare(
      `INSERT INTO tenants (org_id, tier, database_binding_name)
       VALUES (?, 'enterprise', 'ENTERPRISE_HYPERDRIVE')
       ON CONFLICT(org_id) DO UPDATE SET
         tier = excluded.tier,
         database_binding_name = excluded.database_binding_name`,
    ).bind(dedicated.orgId).run();

    const sharedClient = as(shared);
    const enterpriseClient = as(dedicated);
    const sharedOrders = await sharedClient.callTool("list_orders", { ...RANGE, limit: 50 });
    const enterpriseOrders = await enterpriseClient.callTool("list_orders", { ...RANGE, limit: 50 });
    expect(sharedOrders.isError).toBeFalsy();
    expect(enterpriseOrders.isError).toBeFalsy();
    const sharedRefs = new Set(sharedOrders.structuredContent.orders.map((row: { order_ref: string }) => row.order_ref));
    const enterpriseRefs = new Set(enterpriseOrders.structuredContent.orders.map((row: { order_ref: string }) => row.order_ref));
    expect(sharedRefs.size).toBeGreaterThan(enterpriseRefs.size);
    for (const ref of enterpriseRefs) expect(sharedRefs.has(ref)).toBe(false);

    const forgedFromShared = await sharedClient.callTool("list_orders", {
      ...RANGE,
      limit: 50,
      orgId: dedicated.orgId,
      userId: dedicated.userId,
      orderId: [...enterpriseRefs][0],
    });
    const forgedFromEnterprise = await enterpriseClient.callTool("list_orders", {
      ...RANGE,
      limit: 50,
      org_id: shared.orgId,
      user_id: shared.userId,
      orderId: [...sharedRefs][0],
    });
    for (const forged of [forgedFromShared, forgedFromEnterprise]) {
      expect(forged.isError).toBe(true);
      expect(forged.structuredContent?.orders).toBeUndefined();
      expect(JSON.stringify(forged)).toMatch(/unrecognized|invalid|unexpected/i);
    }
    const sharedAgain = await sharedClient.callTool("list_orders", { ...RANGE, limit: 50 });
    const enterpriseAgain = await enterpriseClient.callTool("list_orders", { ...RANGE, limit: 50 });
    expect(sharedAgain.structuredContent.orders.map((row: { order_ref: string }) => row.order_ref)).toEqual([...sharedRefs]);
    expect(enterpriseAgain.structuredContent.orders.map((row: { order_ref: string }) => row.order_ref)).toEqual([...enterpriseRefs]);

    const noWhereDb = new RequestDatabase(env.TEST_DATABASE_URL);
    try {
      const visible = await noWhereDb.forTenant(shared.orgId, async (db) =>
        db.query<{ org_id: string }>("SELECT org_id FROM public.orders"),
      );
      expect(visible.rows.length).toBeGreaterThan(0);
      expect(visible.rows.every((row) => row.org_id === shared.orgId)).toBe(true);
    } finally {
      await noWhereDb.close();
    }

    const resources = await sharedClient.call("resources/list", {});
    const prompts = await sharedClient.send("prompts/list", {});
    expect((resources.resources as Array<{ uri: string }>).map((r) => r.uri)).toEqual([
      "ui://stockroom/orders-v1.html",
      "ui://stockroom/sales-v1.html",
      "ui://stockroom/order-form-v1.html",
    ]);
    expect(prompts.error?.code).toBe(-32601);
    const guessedResource = await sharedClient.send("resources/read", {
      uri: `stockroom://org:${dedicated.orgId}/notes/secret`,
    });
    expect(guessedResource.error).toBeDefined();

    const tools = await sharedClient.call("tools/list", {});
    for (const tool of tools.tools as Array<{ inputSchema: { properties?: Record<string, unknown> } }>) {
      const input = Object.keys(tool.inputSchema.properties ?? {});
      expect(input.filter((key) => ["org_id", "orgId", "user_id", "userId"].includes(key))).toEqual([]);
    }
  });

  it("isolates widget resources, lookup callbacks, and concurrent idempotent create_order across tenants", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const tenantA = await connect({
      email: `widget-a-${suffix}@tenancy.example`,
      password: "correct-horse-battery",
      name: "Widget Tenant A",
    });
    const tenantB = await connect({
      email: `widget-b-${suffix}@tenancy.example`,
      password: "correct-horse-battery",
      name: "Widget Tenant B",
    });
    await seedCompany(tenantA.orgId, "Widget Co A");
    await seedSmallCompany(tenantB.orgId, "Widget Co B");

    const clientA = as(tenantA);
    const clientB = as(tenantB);

    // 1. Unauthenticated resources/list is rejected with 401
    const unauthRes = await SELF.fetch(new Request("https://example.com/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/list", params: {} }),
    }));
    expect(unauthRes.status).toBe(401);

    // 2. Authenticated resources/read returns static template with no tenant data
    const widgetRead = await clientB.call("resources/read", { uri: "ui://stockroom/orders-v1.html" });
    const widgetText = (widgetRead.contents as Array<{ text?: string }>)[0]?.text ?? "";
    expect(widgetText).toContain("<!doctype html>");
    expect(widgetText).not.toContain("Widget Co A");

    // 3. lookup_customers and lookup_products are tenant-scoped
    const bCustomers = await clientB.callTool("lookup_customers", { search: "" });
    expect(bCustomers.isError).toBeFalsy();
    expect((bCustomers.structuredContent.rows as Array<{ name: string }>).map((r) => r.name)).toEqual(["Zainab Raza"]);

    const bProducts = await clientB.callTool("lookup_products", { search: "" });
    expect(bProducts.isError).toBeFalsy();
    expect((bProducts.structuredContent.rows as Array<{ name: string }>).map((r) => r.name)).toEqual(["Cardamom Box"]);

    // 4. open_order_form is static & read-only
    const formOpen = await clientB.callTool("open_order_form", {});
    expect(formOpen.isError).toBeFalsy();
    expect(formOpen.structuredContent).toEqual({ kind: "order-form", products: [], customers: [] });

    // 5. B cannot create an order using A's customer or product
    const crossOrder = await clientB.callTool("create_order", {
      customerName: "Fresh Mart",
      items: [{ productName: "Cardamom Box", quantity: 1 }],
      idempotencyKey: crypto.randomUUID(),
    });
    expect(crossOrder.isError).toBe(true);

    // 6. Concurrent duplicate create_order with the same idempotencyKey creates exactly one order
    const idempotencyKey = crypto.randomUUID();
    const orderArgs = {
      customerName: "Zainab Raza",
      items: [{ productName: "Cardamom Box", quantity: 2 }],
      idempotencyKey,
    };
    const [first, second] = await Promise.all([
      clientB.callTool("create_order", orderArgs),
      clientB.callTool("create_order", orderArgs),
    ]);
    expect(first.isError).toBeFalsy();
    expect(second.isError).toBeFalsy();
    expect(first.structuredContent.orderId).toBe(second.structuredContent.orderId);
    expect(first.structuredContent.total).toBe("70.00");

    // 7. Reusing the same idempotencyKey with different arguments is rejected
    const mismatch = await clientB.callTool("create_order", {
      customerName: "Zainab Raza",
      items: [{ productName: "Cardamom Box", quantity: 3 }],
      idempotencyKey,
    });
    expect(mismatch.isError).toBe(true);

    // 8. RLS on order_submissions prevents A from seeing B's submission even without WHERE
    const noWhereDb = new RequestDatabase(env.TEST_DATABASE_URL);
    try {
      const aSubmissions = await noWhereDb.forTenant(tenantA.orgId, async (db) =>
        db.query<{ org_id: string }>("SELECT org_id FROM public.order_submissions"),
      );
      expect(aSubmissions.rows.every((row) => row.org_id === tenantA.orgId)).toBe(true);
      const bSubmissions = await noWhereDb.forTenant(tenantB.orgId, async (db) =>
        db.query<{ org_id: string; idempotency_key: string }>("SELECT org_id, idempotency_key FROM public.order_submissions"),
      );
      expect(bSubmissions.rows.some((row) => row.idempotency_key === idempotencyKey)).toBe(true);
    } finally {
      await noWhereDb.close();
    }
  });
});
