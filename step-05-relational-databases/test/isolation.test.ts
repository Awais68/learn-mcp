/**
 * Phase 2: every sales query is scoped to the verified caller's company.
 *
 * The tools share tables, so the boundary is the `org_id` the server reads
 * from the token and re-checks against the membership row. A second company
 * gets its own rows; a colleague in the same company gets the same rows,
 * because business data belongs to the company, not to one person.
 */

import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { as } from "./mcp.ts";
import { seedCompany } from "./db.ts";
import { connect, removeFromCompany, setRole } from "./oauth.ts";

const RANGE = { from: "2025-01-01", to: "2025-12-31" };

describe("cross-company isolation", () => {
  it("company B sees none of company A's revenue or anomalies", async () => {
    const a = await connect({
      email: "a@company-a.example",
      password: "correct-horse-battery",
      name: "A",
    });
    await seedCompany(a.orgId, "Company A");

    const b = await connect({
      email: "b@company-b.example",
      password: "correct-horse-battery",
      name: "B",
    });

    const aRevenue = await as(a).callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
    });
    expect(aRevenue.isError).toBeFalsy();
    expect(aRevenue.structuredContent.rows.length).toBeGreaterThan(0);

    const bRevenue = await as(b).callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
    });
    expect(bRevenue.isError).toBeFalsy();
    expect(bRevenue.structuredContent.rows).toEqual([]);
    expect(bRevenue.content[0].text).toContain("No rows matched");

    // A guessed `orgId` is not part of the schema and cannot switch company.
    const guessed = await as(b).callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
      orgId: a.orgId,
    });
    expect(guessed.structuredContent.rows).toEqual([]);

    const bHistory = await as(b).callTool("answer_business_question", {
      question: "customer_order_history",
      email: "amina@karachifoods.example",
      limit: 10,
    });
    expect(bHistory.structuredContent.rows).toEqual([]);

    const aCompare = await as(a).callTool("compare_designs", {
      question: "top_products",
      ...RANGE,
      limit: 10,
    });
    expect(aCompare.structuredContent.anomalies.length).toBeGreaterThan(0);

    const bCompare = await as(b).callTool("compare_designs", {
      question: "top_products",
      ...RANGE,
      limit: 10,
    });
    expect(bCompare.structuredContent.differences).toEqual([]);
    expect(bCompare.structuredContent.anomalies).toEqual([]);
  });

  it("schema metadata is shared, but never contains row data", async () => {
    const result = await as(
      await connect({
        email: "schema@company-a.example",
        password: "correct-horse-battery",
        name: "Schema",
      }),
    ).callTool("describe_schema", {});

    expect(result.isError).toBeFalsy();
    const tables = result.structuredContent.tables.map(
      (table: { name: string }) => table.name,
    );
    expect(tables).toContain("orders");
    expect(tables).toContain("order_items");
    expect(JSON.stringify(result.structuredContent)).not.toContain(
      "amina@karachifoods.example",
    );
  });

  it("a user removed mid-session cannot run a sales query", async () => {
    const a = await connect({
      email: "removed-mid@company-a.example",
      password: "correct-horse-battery",
      name: "Removed",
    });
    await seedCompany(a.orgId, "Removed Co");

    await removeFromCompany(a.userId);

    const result = await as(a).send("tools/call", {
      name: "answer_business_question",
      arguments: { question: "monthly_revenue", ...RANGE },
    });

    // The gate returns a 403 JSON-RPC-shaped error before the tool runs.
    expect(result.error.message).toContain("no longer a member");
  });
});

describe("same-company access", () => {
  it("a colleague in the same company sees the same company data", async () => {
    const owner = await connect({
      email: "shared-owner@shared-company.example",
      password: "correct-horse-battery",
      name: "Shared Owner",
    });
    await seedCompany(owner.orgId, "Shared Company");

    // The colleague signs up with their own personal company, is moved into
    // the owner's company as an ordinary member, then reconnects so the new
    // token carries the owner's org_id.
    const first = await connect({
      email: "colleague@elsewhere.example",
      password: "correct-horse-battery",
      name: "Colleague",
    });
    await moveMemberToCompany(first.userId, owner.orgId, "member");
    const colleague = await connect({
      email: "colleague@elsewhere.example",
      password: "correct-horse-battery",
      name: "Colleague",
    });

    expect(colleague.orgId).toBe(owner.orgId);

    const ownerResult = await as(owner).callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
    });
    const colleagueResult = await as(colleague).callTool(
      "answer_business_question",
      { question: "monthly_revenue", ...RANGE },
    );

    expect(colleagueResult.structuredContent.rows).toEqual(
      ownerResult.structuredContent.rows,
    );
  });
});

describe("same-company roles", () => {
  it("owner/admin can list company members; member gets a clear error", async () => {
    const owner = await connect({
      email: "owner-role@same-company.example",
      password: "correct-horse-battery",
      name: "Owner",
    });

    // Create a second user (gets their own personal company), then move their
    // membership into the owner's company as a member and reconnect so the new
    // token carries the owner's org_id.
    const memberFirst = await connect({
      email: "member-role@other-company.example",
      password: "correct-horse-battery",
      name: "Member",
    });
    await moveMemberToCompany(memberFirst.userId, owner.orgId, "member");
    const member = await connect({
      email: "member-role@other-company.example",
      password: "correct-horse-battery",
      name: "Member",
    });
    expect(member.orgId).toBe(owner.orgId);

    const ownerResult = await as(owner).callTool("list_company_members", {});
    expect(ownerResult.isError).toBeFalsy();
    const names = ownerResult.structuredContent.members.map(
      (m: { name: string }) => m.name,
    );
    expect(names).toContain("Owner");
    expect(names).toContain("Member");

    const memberResult = await as(member).callTool("list_company_members", {});
    expect(memberResult.isError).toBe(true);
    expect(memberResult.content[0].text).toContain('You are a "member"');
    expect(memberResult.content[0].text).toContain("owner or admin");
    expect(memberResult.content[0].text).toContain("do not retry");

    // Promote to admin and confirm access. Role is re-read from DB per request,
    // so the existing token is enough.
    await setRole(member.userId, "admin");
    const adminResult = await as(member).callTool("list_company_members", {});
    expect(adminResult.isError).toBeFalsy();
  });
});

// Helper uses D1 directly through the test env binding.
async function moveMemberToCompany(
  userId: string,
  organizationId: string,
  role: string,
) {
  await env.AUTH_DB.prepare(
    "UPDATE member SET organizationId = ?, role = ? WHERE userId = ?",
  )
    .bind(organizationId, role, userId)
    .run();
}
