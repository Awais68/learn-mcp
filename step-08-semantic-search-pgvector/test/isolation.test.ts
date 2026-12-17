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
import { sendUnauthenticated } from "./mcp.ts";
import { seedCompany, seedSmallCompany } from "./db.ts";
import { connect, removeFromCompany, setRole } from "./oauth.ts";

const RANGE = { from: "2025-12-01", to: "2026-11-30" };

describe("cross-company isolation", () => {
  it("does not switch companies when a tool argument names another company", async () => {
    const a = await connect({
      email: "forged-target-a@company-a.example",
      password: "correct-horse-battery",
      name: "A",
    });
    await seedCompany(a.orgId, "Company A");
    const b = await connect({
      email: "forged-target-b@company-b.example",
      password: "correct-horse-battery",
      name: "B",
    });
    await seedSmallCompany(b.orgId, "Company B");

    const own = await as(a).callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
    });
    const forged = await as(a).callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
      orgId: b.orgId,
      userId: b.userId,
    });

    expect(forged.isError).toBeFalsy();
    expect(forged.structuredContent.rows).toEqual(own.structuredContent.rows);
  });

  it("company B with its own data sees only its own rows; demo company never sees B's data", async () => {
    // Company A: gets the full demo data set
    const a = await connect({
      email: "a@company-a.example",
      password: "correct-horse-battery",
      name: "A",
    });
    await seedCompany(a.orgId, "Company A");

    // Company B: gets a small independent data set (1 customer, 1 product, 2 orders)
    const b = await connect({
      email: "b@company-b.example",
      password: "correct-horse-battery",
      name: "B",
    });
    await seedSmallCompany(b.orgId, "Company B");

    // Company A sees its own revenue (lots of rows)
    const aRevenue = await as(a).callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
    });
    expect(aRevenue.isError).toBeFalsy();
    expect(aRevenue.structuredContent.rows.length).toBe(12);

    // Company B sees only its own 2 months of revenue
    const bRevenue = await as(b).callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
    });
    expect(bRevenue.isError).toBeFalsy();
    expect(bRevenue.structuredContent.rows.length).toBe(2);
    // Cross-check: B's total is exactly 350.00 (4×35 + 6×35)
    const bTotal = bRevenue.structuredContent.rows.reduce(
      (sum: number, row: { revenue: string }) => sum + Number(row.revenue),
      0,
    );
    expect(bTotal).toBeCloseTo(350.0, 2);

    // B's top products shows only Cardamom Box
    const bProducts = await as(b).callTool("answer_business_question", {
      question: "top_products",
      ...RANGE,
      limit: 10,
    });
    expect(bProducts.structuredContent.rows).toHaveLength(1);
    expect(bProducts.structuredContent.rows[0].product).toBe("Cardamom Box");

    // B's best customers shows only Zainab
    const bCustomers = await as(b).callTool("answer_business_question", {
      question: "best_customers",
      ...RANGE,
      limit: 10,
    });
    expect(bCustomers.structuredContent.rows).toHaveLength(1);
    expect(bCustomers.structuredContent.rows[0].customer).toBe("Zainab Raza");

    // All ten questions work for B (return rows)
    for (const question of [
      "monthly_revenue",
      "top_products",
      "best_customers",
      "revenue_by_category",
      "revenue_by_city",
      "average_order_value",
      "repeat_customers",
      "new_customers_by_month",
      "largest_orders",
      "slow_moving_products",
    ] as const) {
      const result = await as(b).callTool("answer_business_question", {
        question,
        ...RANGE,
      });
      expect(result.isError).toBeFalsy();
      // Most questions return rows; average_order_value always returns 1
      if (question === "average_order_value") {
        expect(result.structuredContent.rows).toHaveLength(1);
      }
    }

    // A never sees B's product or customer
    const aProducts = await as(a).callTool("answer_business_question", {
      question: "top_products",
      ...RANGE,
      limit: 25,
    });
    const aProductNames = aProducts.structuredContent.rows.map(
      (r: { product: string }) => r.product,
    );
    expect(aProductNames).not.toContain("Cardamom Box");

    const aCustomers = await as(a).callTool("answer_business_question", {
      question: "best_customers",
      ...RANGE,
      limit: 25,
    });
    const aCustomerNames = aCustomers.structuredContent.rows.map(
      (r: { customer: string }) => r.customer,
    );
    expect(aCustomerNames).not.toContain("Zainab Raza");

    // A guessed `orgId` input is not part of the schema and cannot switch company
    const guessed = await as(b).callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
      orgId: a.orgId,
    });
    expect(guessed.structuredContent.rows.length).toBe(2);
  }, 120_000);

  it("compare_designs is also isolated: B sees no anomalies", async () => {
    const a = await connect({
      email: "compare-a@company-a.example",
      password: "correct-horse-battery",
      name: "Compare A",
    });
    await seedCompany(a.orgId, "Compare A");

    const b = await connect({
      email: "compare-b@company-b.example",
      password: "correct-horse-battery",
      name: "Compare B",
    });
    await seedSmallCompany(b.orgId, "Compare B");

    const aCompare = await as(a).callTool("compare_designs", {
      question: "revenue_by_product",
      ...RANGE,
      limit: 10,
    });
    expect(aCompare.structuredContent.anomalies.length).toBeGreaterThan(0);

    const bCompare = await as(b).callTool("compare_designs", {
      question: "revenue_by_product",
      ...RANGE,
      limit: 10,
    });
    // B's flat data is clean: no anomalies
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

    expect(result.error.message).toContain("no longer a member");
  });
});

describe("unauthenticated access", () => {
  it("returns 401 for a request with no token", async () => {
    const response = await sendUnauthenticated("tools/list");
    expect(response.status).toBe(401);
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

    await setRole(member.userId, "admin");
    const adminResult = await as(member).callTool("list_company_members", {});
    expect(adminResult.isError).toBeFalsy();
  });

  it("refuses an administrator token immediately after demotion", async () => {
    const connection = {
      email: "demoted-admin@company.example",
      password: "correct-horse-battery",
      name: "Admin",
    };
    const initial = await connect(connection);
    await setRole(initial.userId, "admin");
    const adminToken = await connect(connection);

    const before = await as(adminToken).callTool("list_company_members", {});
    expect(before.isError).toBeFalsy();

    await setRole(adminToken.userId, "member");
    const after = await as(adminToken).callTool("list_company_members", {});
    expect(after.isError).toBe(true);
    expect(after.content[0].text).toContain('You are a "member"');
  });
});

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
