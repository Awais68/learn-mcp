/**
 * The sales tools, through `/mcp`, as a signed-in rep.
 *
 * These tests care about the contract a model sees: the tool list, the input
 * schemas, the text answer and the structured content. The data comes from
 * the demo company the migrations seed, copied into this test user's own
 * company before the first call.
 */

import { describe, expect, it } from "vitest";

import { call, callTool } from "./mcp.ts";

const RANGE = { from: "2025-12-01", to: "2026-11-30" };

const MONEY = /^\d+\.\d{2}$/;

/* ---------------------------------------------------------------- tool list */

describe("tool list", () => {
  it("advertises sales and company tools with their read/write annotations", async () => {
    const result = await call("tools/list");
    const tools = result.tools as Array<{
      name: string;
      annotations?: {
        readOnlyHint?: boolean;
        destructiveHint?: boolean;
        idempotentHint?: boolean;
        openWorldHint?: boolean;
      };
    }>;

    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "add_policy_document",
      "answer_business_question",
      "compare_designs",
      "create_order",
      "describe_schema",
      "find_products",
      "get_company_settings",
      "get_sales_summary",
      "invite_member",
      "list_company_members",
      "list_my_companies",
      "list_orders",
      "lookup_customers",
      "lookup_products",
      "open_order_form",
      "remove_member",
      "search_sales_policy",
      "update_company_settings",
    ]);

    const writeTools = new Set(["create_order", "invite_member", "remove_member", "update_company_settings", "add_policy_document"]);
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint).toBe(!writeTools.has(tool.name));
      if (!writeTools.has(tool.name)) expect(tool.annotations?.destructiveHint ?? false).toBe(false);
    }
  });

  it("no tool's input schema contains an org, user or SQL field", async () => {
    const result = await call("tools/list");
    const tools = result.tools as Array<{
      name: string;
      inputSchema?: { properties?: Record<string, unknown> };
    }>;

    for (const tool of tools) {
      const props = tool.inputSchema?.properties ?? {};
      const keys = Object.keys(props).map((k) => k.toLowerCase());
      expect(keys).not.toContain("org");
      expect(keys).not.toContain("orgid");
      expect(keys).not.toContain("org_id");
      expect(keys).not.toContain("user");
      expect(keys).not.toContain("userid");
      expect(keys).not.toContain("user_id");
      expect(keys).not.toContain("sql");
      expect(keys).not.toContain("query");
    }
  });
});

/* --------------------------------------------------------- describe_schema */

describe("describe_schema", () => {
  it("reads the live catalog with keys and constraints", async () => {
    const result = await callTool("describe_schema", {});
    expect(result.isError).toBeFalsy();

    const content = result.structuredContent;
    expect(content.summary).toContain("org_id");

    const tables = content.tables as Array<{
      schema: string;
      name: string;
      note?: string;
      columns: Array<{ name: string }>;
      primaryKey: string[];
      foreignKeys: Array<{ referencesTable: string }>;
      uniqueConstraints: string[][];
    }>;

    const publicNames = tables
      .filter((t) => t.schema === "public")
      .map((t) => t.name);
    expect(publicNames).toEqual(
      expect.arrayContaining([
        "companies",
        "customers",
        "categories",
        "products",
        "orders",
        "order_items",
      ]),
    );

    const flatSales = tables.find(
      (t) => t.schema === "staging" && t.name === "flat_sales",
    );
    expect(flatSales).toBeDefined();
    expect(flatSales?.note).toBe("the old flat import");

    const orders = tables.find(
      (t) => t.schema === "public" && t.name === "orders",
    );
    expect(orders?.primaryKey).toEqual(
      expect.arrayContaining(["org_id", "order_id"]),
    );
    expect(orders?.columns.find((c) => c.name === "org_id")).toBeDefined();
    expect(
      orders?.foreignKeys.some((fk) =>
        fk.referencesTable === "public.customers",
      ),
    ).toBe(true);
  });
});

/* ------------------------------------------------ answer_business_question */

describe("answer_business_question", () => {
  it("monthly_revenue returns 12 months of data with money strings", async () => {
    const result = await callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
    });
    expect(result.isError).toBeFalsy();

    const content = result.structuredContent;
    expect(content.question).toBe("monthly_revenue");
    expect(content.period).toEqual(RANGE);
    expect(content.rowCount).toBe(12);
    expect(content.rows).toHaveLength(12);

    for (const row of content.rows) {
      expect(row.month).toMatch(/^202[56]-\d{2}$/);
      expect(typeof row.revenue).toBe("string");
      expect(row.revenue).toMatch(MONEY);
      expect(typeof row.order_count).toBe("number");
    }
  });

  it("top_products ranks and truncates", async () => {
    const result = await callTool("answer_business_question", {
      question: "top_products",
      ...RANGE,
      limit: 3,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows).toHaveLength(3);
    expect(result.structuredContent.truncated).toBe(true);

    const revenues = result.structuredContent.rows.map(
      (row: { revenue: string }) => Number(row.revenue),
    );
    expect(revenues).toEqual([...revenues].sort((a, b) => b - a));
  });

  it("best_customers returns customers with revenue", async () => {
    const result = await callTool("answer_business_question", {
      question: "best_customers",
      ...RANGE,
      limit: 5,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows.length).toBeGreaterThan(0);
    for (const row of result.structuredContent.rows) {
      expect(row.customer).toBeTruthy();
      expect(row.revenue).toMatch(MONEY);
    }
  });

  it("revenue_by_category returns categories", async () => {
    const result = await callTool("answer_business_question", {
      question: "revenue_by_category",
      ...RANGE,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows.length).toBeGreaterThan(0);
  });

  it("revenue_by_city returns cities with revenue", async () => {
    const result = await callTool("answer_business_question", {
      question: "revenue_by_city",
      ...RANGE,
      limit: 5,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows.length).toBeGreaterThan(0);
    for (const row of result.structuredContent.rows) {
      expect(row.city).toBeTruthy();
      expect(row.revenue).toMatch(MONEY);
    }
  });

  it("average_order_value returns a single-row aggregate", async () => {
    const result = await callTool("answer_business_question", {
      question: "average_order_value",
      ...RANGE,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows).toHaveLength(1);
    expect(result.structuredContent.rows[0].order_count).toBe(126);
    expect(result.structuredContent.rows[0].revenue).toMatch(MONEY);
    expect(result.structuredContent.rows[0].average_order_value).toMatch(MONEY);
  });

  it("repeat_customers returns customers with 2+ orders", async () => {
    const result = await callTool("answer_business_question", {
      question: "repeat_customers",
      ...RANGE,
      limit: 25,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows.length).toBeGreaterThanOrEqual(4);
    for (const row of result.structuredContent.rows) {
      expect(row.order_count).toBeGreaterThanOrEqual(2);
    }
  });

  it("new_customers_by_month returns monthly counts", async () => {
    const result = await callTool("answer_business_question", {
      question: "new_customers_by_month",
      ...RANGE,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows.length).toBeGreaterThan(0);
    for (const row of result.structuredContent.rows) {
      expect(row.month).toMatch(/^202[56]-\d{2}$/);
      expect(typeof row.new_customers).toBe("number");
    }
  });

  it("largest_orders returns orders ranked by total", async () => {
    const result = await callTool("answer_business_question", {
      question: "largest_orders",
      ...RANGE,
      limit: 5,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows).toHaveLength(5);
    const totals = result.structuredContent.rows.map(
      (row: { total: string }) => Number(row.total),
    );
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
  });

  it("slow_moving_products returns products with least revenue", async () => {
    const result = await callTool("answer_business_question", {
      question: "slow_moving_products",
      ...RANGE,
      limit: 5,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows).toHaveLength(5);
    const revenues = result.structuredContent.rows.map(
      (row: { revenue: string }) => Number(row.revenue),
    );
    expect(revenues).toEqual([...revenues].sort((a, b) => a - b));
  });

  /* ---------------------------------------------- cross-check two results */

  it("monthly revenue sums to the same total as average_order_value reports", async () => {
    const monthly = await callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
    });
    const monthlyTotal = monthly.structuredContent.rows.reduce(
      (sum: number, row: { revenue: string }) => sum + Number(row.revenue),
      0,
    );

    const avg = await callTool("answer_business_question", {
      question: "average_order_value",
      ...RANGE,
    });
    const totalRevenue = Number(avg.structuredContent.rows[0].revenue);

    expect(Math.abs(monthlyTotal - totalRevenue)).toBeLessThan(0.01);
  });

  it("category revenues sum to the same total as monthly revenue", async () => {
    const categories = await callTool("answer_business_question", {
      question: "revenue_by_category",
      ...RANGE,
      limit: 25,
    });
    const categoryTotal = categories.structuredContent.rows.reduce(
      (sum: number, row: { revenue: string }) => sum + Number(row.revenue),
      0,
    );

    const avg = await callTool("answer_business_question", {
      question: "average_order_value",
      ...RANGE,
    });
    const totalRevenue = Number(avg.structuredContent.rows[0].revenue);

    expect(Math.abs(categoryTotal - totalRevenue)).toBeLessThan(0.01);
  });

  /* ----------------------------------------------------- input validation */

  it("refuses a range longer than 24 months", async () => {
    const result = await callTool("answer_business_question", {
      question: "monthly_revenue",
      from: "2024-01-01",
      to: "2026-12-31",
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/24 months/i);
  });

  it("refuses from after to", async () => {
    const result = await callTool("answer_business_question", {
      question: "monthly_revenue",
      from: "2026-06-01",
      to: "2026-01-01",
    });
    expect(result.isError).toBe(true);
  });
});

/* ------------------------------------------------------- compare_designs */

describe("compare_designs", () => {
  it("reports differences and anomaly kinds for revenue_by_product", async () => {
    const result = await callTool("compare_designs", {
      question: "revenue_by_product",
      ...RANGE,
      limit: 10,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.differences.length).toBeGreaterThan(0);

    const types = new Set(
      (result.structuredContent.anomalies as Array<{ type: string }>).map(
        (a) => a.type,
      ),
    );
    expect(types).toEqual(
      new Set(["insert", "update", "delete", "duplicate"]),
    );
  });

  it("compares revenue_by_customer and revenue_by_category", async () => {
    const customers = await callTool("compare_designs", {
      question: "revenue_by_customer",
      ...RANGE,
      limit: 10,
    });
    expect(customers.isError).toBeFalsy();
    expect(customers.structuredContent.flat.rows.length).toBeGreaterThan(0);
    expect(customers.structuredContent.differences.length).toBeGreaterThan(0);

    const categories = await callTool("compare_designs", {
      question: "revenue_by_category",
      ...RANGE,
      limit: 10,
    });
    expect(categories.isError).toBeFalsy();
    expect(categories.structuredContent.flat.rows.length).toBeGreaterThan(0);
  });

  it("compares customer_cities and finds the two-city anomaly", async () => {
    const result = await callTool("compare_designs", {
      question: "customer_cities",
      ...RANGE,
      limit: 25,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.anomalies.length).toBeGreaterThan(0);
    const updateAnomaly = result.structuredContent.anomalies.find(
      (a: { type: string }) => a.type === "update",
    );
    expect(updateAnomaly).toBeDefined();
    expect(updateAnomaly.description).toContain("city");
  });
});
