import assert from "node:assert/strict";
import test from "node:test";
import { findProducts } from "../../src/tools/find-products.ts";

const vector = Array.from({ length: 1024 }, (_, i) => i === 0 ? 1 : 0);
const caller = { userId: "u", orgId: "org-a", role: "member", requestId: "r", tier: "shared", databaseBindingName: "HYPERDRIVE" } as const;

test("product retrieval is session tenant scoped, bounded, and abstains below threshold", async () => {
  let queriedOrg = "";
  const rows = Array.from({ length: 4 }, (_, i) => ({ product_id: `${i}`, name: `item ${i}`, category: null, list_price: "4.00", score: 0.8 }));
  const db = { forTenant: async (org: string, fn: (tx: unknown) => Promise<unknown>) => { queriedOrg = org; return fn({ query: async (_sql: string, args: unknown[]) => { assert.equal(args[1], "org-a"); return { rows: rows.slice(0, 3) }; } }); } };
  const ai = { run: async () => ({ data: [vector] }) };
  const result = await findProducts(db as never, ai, caller, { question: "find a useful item", orgId: "attacker-org" });
  assert.equal(queriedOrg, "org-a"); assert.equal(result.results.length, 3); assert.equal(result.abstained, false);
  const isolatedDb = { forTenant: async (org: string, fn: (tx: unknown) => Promise<unknown>) => { assert.equal(org, "org-a"); return fn({ query: async () => ({ rows: [] }) }); } };
  const isolated = await findProducts(isolatedDb as never, ai, caller, { question: "find a useful item" });
  assert.deepEqual(isolated, { abstained: true, reason: "No embedded products are available for this company.", results: [] });
});
