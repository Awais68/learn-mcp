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

const RANGE = { from: "2025-01-01", to: "2025-12-31" };

const MONEY = /^\d+\.\d{2}$/;

describe("tool list", () => {
  it("advertises only read-only sales tools plus the role check", async () => {
    const result = await call("tools/list");
    const tools = result.tools as Array<{
      name: string;
      annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
    }>;

    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "answer_business_question",
      "compare_designs",
      "describe_schema",
      "list_company_members",
    ]);

    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint).toBe(true);
      expect(tool.annotations?.destructiveHint ?? false).toBe(false);
    }
  });
});

describe("describe_schema", () => {
  it("reads the live catalog and the relationships", async () => {
    const result = await callTool("describe_schema", {});
    expect(result.isError).toBeFalsy();

    const content = result.structuredContent;
    expect(content.summary).toContain("org_id");

    const tables = content.tables as Array<{
      schema: string;
      name: string;
      columns: Array<{ name: string; primaryKey: boolean }>;
    }>;
    const names = tables.map((table) => table.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "companies",
        "customers",
        "categories",
        "products",
        "orders",
        "order_items",
      ]),
    );
    expect(names).not.toContain("flat_sales");

    const orders = tables.find((table) => table.name === "orders");
    expect(orders?.columns.find((column) => column.name === "org_id")).toBeDefined();
    expect(orders?.columns.some((column) => column.primaryKey)).toBe(true);

    const relationships = content.relationships as Array<{
      from: string;
      to: string;
      kind: string;
    }>;
    expect(relationships).toEqual(
      expect.arrayContaining([
        { from: "public.customers", to: "public.orders", kind: "one-to-many" },
        { from: "public.orders", to: "public.order_items", kind: "one-to-many" },
      ]),
    );
  });

  it("can include the staging schema when asked", async () => {
    const result = await callTool("describe_schema", { includeStaging: true });
    const names = (result.structuredContent.tables as Array<{ name: string }>).map(
      (table) => table.name,
    );
    expect(names).toContain("flat_sales");
    expect(names).toContain("flat_sales_1nf");
  });
});

describe("answer_business_question", () => {
  it("returns monthly revenue with exact money strings and numeric counts", async () => {
    const result = await callTool("answer_business_question", {
      question: "monthly_revenue",
      ...RANGE,
    });

    expect(result.isError).toBeFalsy();
    const content = result.structuredContent;
    expect(content.question).toBe("monthly_revenue");
    expect(content.rowCount).toBe(12);
    expect(content.rows).toHaveLength(12);

    for (const row of content.rows) {
      expect(row.month).toMatch(/^2025-\d{2}$/);
      expect(typeof row.revenue).toBe("string");
      expect(row.revenue).toMatch(MONEY);
      expect(typeof row.order_count).toBe("number");
    }
  });

  it("ranks products and reports truncation", async () => {
    const result = await callTool("answer_business_question", {
      question: "top_products",
      ...RANGE,
      limit: 3,
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.rows).toHaveLength(3);
    expect(result.structuredContent.truncated).toBe(true);
    expect(result.structuredContent.rowCount).toBe(3);

    const revenues = result.structuredContent.rows.map((row: { revenue: string }) =>
      Number(row.revenue),
    );
    expect(revenues).toEqual([...revenues].sort((a, b) => b - a));
  });

  it("answers all the other approved questions", async () => {
    const topCustomers = await callTool("answer_business_question", {
      question: "top_customers",
      ...RANGE,
      limit: 50,
    });
    expect(topCustomers.structuredContent.rows.length).toBeGreaterThan(0);

    const categories = await callTool("answer_business_question", {
      question: "revenue_by_category",
      ...RANGE,
    });
    expect(categories.structuredContent.rows.length).toBeGreaterThan(0);

    const average = await callTool("answer_business_question", {
      question: "average_order_value",
      ...RANGE,
    });
    expect(average.structuredContent.rows).toHaveLength(1);
    expect(average.structuredContent.rows[0].order_count).toBe(22);
    expect(average.structuredContent.rows[0].revenue).toMatch(MONEY);

    const perMonth = await callTool("answer_business_question", {
      question: "orders_per_month",
      year: 2025,
    });
    expect(perMonth.structuredContent.rows).toHaveLength(12);

    const history = await callTool("answer_business_question", {
      question: "customer_order_history",
      email: "AMINA@karachifoods.example",
      limit: 10,
    });
    expect(history.structuredContent.rows).toHaveLength(5);
    for (const row of history.structuredContent.rows) {
      expect(row.ordered_on).toMatch(/^2025-\d{2}-\d{2}$/);
    }

    const product = await callTool("answer_business_question", {
      question: "product_sales",
      productName: "ATLAS WIDGET",
      ...RANGE,
    });
    expect(product.structuredContent.rows).toHaveLength(4);

    const cities = await callTool("answer_business_question", {
      question: "customers_by_city",
      ...RANGE,
      limit: 2,
    });
    expect(cities.structuredContent.rows).toHaveLength(2);
    expect(cities.structuredContent.truncated).toBe(true);

    const repeat = await callTool("answer_business_question", {
      question: "repeat_customers",
      ...RANGE,
      minOrders: 3,
    });
    expect(repeat.structuredContent.rows.length).toBeGreaterThanOrEqual(4);
    for (const row of repeat.structuredContent.rows) {
      expect(row.order_count).toBeGreaterThanOrEqual(3);
    }
  });

  it("refuses a range longer than 24 months without touching the database", async () => {
    const result = await callTool("answer_business_question", {
      question: "monthly_revenue",
      from: "2024-01-01",
      to: "2026-12-31",
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/24 months/i);
  });
});

describe("compare_designs", () => {
  it("reports differences and all four anomaly kinds", async () => {
    const result = await callTool("compare_designs", {
      question: "top_products",
      ...RANGE,
      limit: 10,
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.differences.length).toBeGreaterThan(0);

    const types = new Set(
      (result.structuredContent.anomalies as Array<{ type: string }>).map(
        (anomaly) => anomaly.type,
      ),
    );
    expect(types).toEqual(
      new Set(["insert", "update", "delete", "duplicate"]),
    );
  });

  it("compares monthly revenue and top customers too", async () => {
    const monthly = await callTool("compare_designs", {
      question: "monthly_revenue",
      ...RANGE,
      limit: 10,
    });

    expect(monthly.isError).toBeFalsy();
    expect(monthly.structuredContent.normalized.rows).toHaveLength(12);
    expect(monthly.structuredContent.flat.rows).toHaveLength(12);
    expect(monthly.structuredContent.differences.length).toBeGreaterThan(0);

    const customers = await callTool("compare_designs", {
      question: "top_customers",
      ...RANGE,
      limit: 10,
    });

    expect(customers.isError).toBeFalsy();
    expect(customers.structuredContent.flat.rows.length).toBeGreaterThan(0);
    // The flat import has Amina in two cities; the normalized table has one.
    expect(customers.structuredContent.differences.length).toBeGreaterThan(0);
  });
});
