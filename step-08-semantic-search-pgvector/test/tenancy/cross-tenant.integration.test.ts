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
    expect(forgedFromShared.structuredContent.orders.map((row: { order_ref: string }) => row.order_ref)).toEqual([...sharedRefs]);
    expect(forgedFromEnterprise.structuredContent.orders.map((row: { order_ref: string }) => row.order_ref)).toEqual([...enterpriseRefs]);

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

    const resources = await sharedClient.send("resources/list", {});
    const prompts = await sharedClient.send("prompts/list", {});
    expect(resources.error?.code).toBe(-32601);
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

  it("documents that no resource URI or prompt can currently carry company data", async () => {
    const user = await connect({
      email: `empty-surfaces-${crypto.randomUUID().slice(0, 8)}@tenancy.example`,
      password: "correct-horse-battery",
      name: "Surface check",
    });
    const response = await SELF.fetch(new Request("https://example.com/mcp", {
      method: "POST",
      headers: { authorization: `Bearer ${user.accessToken}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/list", params: { _meta: { "io.modelcontextprotocol/protocol-version": "2026-07-28", "io.modelcontextprotocol/client-info": { name: "test", version: "1" } } } }),
    }));
    expect(response.status).toBe(200);
  });
});
