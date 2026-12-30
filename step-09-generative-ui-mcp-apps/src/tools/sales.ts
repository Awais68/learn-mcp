/**
 * Sales tools: three read-only tools from step 05, plus three production tools
 * added in step 06 (list_orders, get_sales_summary, create_order).
 */
import { z } from 'zod';
import { widgetUris } from '../../widgets/resources.ts';
import { checkPayloadSize } from '../../widgets/shared/contracts.ts';
import { lookup, lookupInput, lookupOutput } from '../db/lookups.ts';
import { OrderInputError } from '../db/create-order.ts';
import type { McpServer } from "@modelcontextprotocol/server";

import { DatabaseUnavailableError } from "../db/client.ts";
import type { RequestDatabase } from "../db/client.ts";
import {
  answerBusinessQuestionInput,
  answerBusinessQuestionOutput,
  runBusinessQuestion,
  type QuestionResult,
} from "../db/questions.ts";
import {
  compareDesigns,
  compareDesignsInput,
  compareDesignsOutput,
} from "../db/compare.ts";
import {
  describeSchema,
  describeSchemaInput,
  describeSchemaOutput,
} from "../db/schema.ts";
import {
  listOrders,
  listOrdersInput,
  listOrdersOutput,
} from "../db/orders.ts";
import {
  getSalesSummary,
  getSalesSummaryInput,
  getSalesSummaryOutput,
} from "../db/summary.ts";
import {
  createOrder,
  createOrderInput,
  createOrderOutput,
} from "../db/create-order.ts";
import type { Caller } from "../tenant.ts";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export function registerSalesTools(
  server: McpServer,
  db: RequestDatabase,
  caller: Caller,
): void {
  const allowed = () => {
    // caller is rebuilt by resolveCaller from verified claims + current D1
    // membership on EVERY HTTP request, including widget callbacks.
    if (!caller.orgId || !caller.userId || !['owner', 'admin', 'member'].includes(caller.role)) throw new OrderInputError('Access denied: reconnect with a current company membership and sales role.');
  };
  for (const kind of ['customers', 'products'] as const) server.registerTool(`lookup_${kind}`, {
    title: `Find ${kind} for an order`, description: `Search the signed-in company's ${kind} by name. Bounded, paginated, read-only. No identity arguments.`,
    inputSchema: lookupInput, outputSchema: lookupOutput, annotations: READ_ONLY,
  }, async input => {
    try { allowed(); const result = await db.forTenant(caller.orgId, tx => lookup(tx, caller.orgId, kind, input));
      return boundedResult(result.summary + '\n' + result.rows.map(row => `${row.name}${row.price ? `: ${row.price}` : ''}`).join('\n'), result);
    } catch (error) { return databaseError(error, 'look up catalog'); }
  });
  server.registerTool('open_order_form', {
    title: 'Open an order entry form', description: 'Open an interactive order form. Search customers and products, review quantity, then explicitly submit. Opening this form does not create an order.',
    inputSchema: z.strictObject({}), annotations: READ_ONLY,
    _meta: { ui: { resourceUri: widgetUris[2] } },
  }, async () => {
    try { allowed(); return boundedResult('Order form ready. Search customers and products with lookup_customers and lookup_products; then call create_order with exact names, quantities and a UUID idempotencyKey. Reuse the key and arguments on retries.', { kind: 'order-form', products: [], customers: [] }); }
    catch (error) { return databaseError(error, 'open order form'); }
  });
  server.registerTool(
    "describe_schema",
    {
      title: "Describe the sales database",
      description:
        "Shows every table in Stockroom's sales database — its columns " +
        "with types and nullability, primary key, foreign keys and unique " +
        "constraints — read from the live catalog. Use this before answering " +
        "a data question, or when the rep asks what data is available. The " +
        "staging schema's flat_sales table (the old flat import) is included " +
        "and marked. Every business table is scoped to the signed-in " +
        "company; no company argument exists.",
      inputSchema: describeSchemaInput,
      outputSchema: describeSchemaOutput,
      annotations: READ_ONLY,
    },
    async () => {
      try {
        allowed();
        const result = await db.forTenant(caller.orgId, (tx) =>
          describeSchema(tx),
        );
        return boundedResult(result.summary + '', result);
      } catch (error) {
        return databaseError(error, "describe the schema");
      }
    },
  );

  server.registerTool(
    "answer_business_question",
    {
      title: "Answer a sales question",
      description:
        "Answers one of ten approved sales questions from the signed-in " +
        "company's data. Choose a `question` enum value and optionally pass " +
        "`from`, `to` (YYYY-MM-DD) and `limit`; the server runs a fixed, " +
        "parameterised SQL statement — you never write SQL. The ten questions " +
        "are: monthly_revenue, top_products, best_customers, " +
        "revenue_by_category, revenue_by_city, average_order_value, " +
        "repeat_customers, new_customers_by_month, largest_orders and " +
        "slow_moving_products. The sample data covers 2025-12-01 to " +
        "2026-11-30; pass explicit dates for questions like \"last month\" " +
        "or \"this quarter\". If the rep's question does not match any of " +
        "the ten, say so and use describe_schema to suggest what data " +
        "exists. Never invent a number. Money is an exact decimal string.",
      inputSchema: answerBusinessQuestionInput,
      outputSchema: answerBusinessQuestionOutput,
      annotations: READ_ONLY,
    },
    async (input) => {
      try {
        allowed();
        const result = await db.forTenant(caller.orgId, (tx) =>
          runBusinessQuestion(tx, caller.orgId, input),
        );
        return boundedResult(result.summary + '', result);
      } catch (error) {
        return databaseError(error, `answer ${input.question}`);
      }
    },
  );

  server.registerTool(
    "list_orders",
    {
      title: "List orders with pagination",
      description:
        "Shows an interactive OrdersTable and lists orders for the signed-in company with cursor-based pagination. " +
        "Filter by date range, status, and customer name. Returns order " +
        "reference, customer, date, status, total and item count. Pass the " +
        "returned `nextCursor` as `cursor` to get the next page. The first " +
        "call omits `cursor`. Results are ordered newest first.",
      inputSchema: listOrdersInput,
      outputSchema: listOrdersOutput,
      _meta: { ui: { resourceUri: widgetUris[0] } },
      annotations: READ_ONLY,
    },
    async (input) => {
      try {
        allowed();
        const result = await db.forTenant(caller.orgId, (tx) =>
          listOrders(tx, caller.orgId, input),
        );
        return boundedResult(result.summary + '\n' + result.orders.map(row => `${row.order_ref}: ${row.customer}, ${row.ordered_on}, ${row.status}, ${row.total}`).join('\n'), result);
      } catch (error) {
        return databaseError(error, "list orders");
      }
    },
  );

  server.registerTool(
    "get_sales_summary",
    {
      title: "Summarize sales by month, product or customer",
      description:
        "Shows an interactive SalesChart and aggregates the signed-in company's sales data grouped by month, " +
        "product or customer. Returns order count, units sold and revenue " +
        "for each group. Use `groupBy: 'month'` for a time series, " +
        "'product' for top products by revenue, or 'customer' for top " +
        "customers. The date range and limit are configurable.",
      inputSchema: getSalesSummaryInput,
      outputSchema: getSalesSummaryOutput,
      _meta: { ui: { resourceUri: widgetUris[1] } },
      annotations: READ_ONLY,
    },
    async (input) => {
      try {
        allowed();
        const result = await db.forTenant(caller.orgId, (tx) =>
          getSalesSummary(tx, caller.orgId, input),
        );
        return boundedResult(result.summary + '\n' + result.rows.map(row => `${row.group}: ${row.revenue}, ${row.orderCount} orders, ${row.unitsSold} units`).join('\n'), result);
      } catch (error) {
        return databaseError(error, `summarize by ${input.groupBy}`);
      }
    },
  );

  server.registerTool(
    "create_order",
    {
      title: "Create a new order",
      description:
        "Creates an order for the signed-in company in a single transaction. " +
        "Pass the exact customer name and one or more items (product name + " +
        "quantity). The server resolves the customer and products, prices at " +
        "current list price, and generates the order reference. If a customer " +
        "or product is not found the whole order is rejected with a clear " +
        "message — no partial orders are created. The order starts as 'paid'. Supply a UUID idempotencyKey per intended order, and reuse it with identical arguments for retries.",
      inputSchema: createOrderInput,
      outputSchema: createOrderOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input) => {
      try {
        allowed();
        const result = await db.forTenant(caller.orgId, (tx) =>
          createOrder(tx, caller.orgId, input, caller.userId),
        );
        return boundedResult(result.summary + '', result);
      } catch (error) {
        return databaseError(error, "create order");
      }
    },
  );

  server.registerTool(
    "compare_designs",
    {
      title: "Compare the flat and normalized designs",
      description:
        "Answers one of four comparison questions — revenue_by_customer, " +
        "revenue_by_product, revenue_by_category or customer_cities — from " +
        "both the messy flat import and the normalized tables, then reports " +
        "where they differ and which anomalies (duplicate rows, customers " +
        "with two cities, products with two prices, packed multi-value cells) " +
        "the flat design shows. Use it when the rep asks why the normalized " +
        "schema is worth the extra tables. Read-only: it never changes the " +
        "data. Pass from and to as inclusive YYYY-MM-DD dates (at most 24 " +
        "months); limit picks how many rows to compare.",
      inputSchema: compareDesignsInput,
      outputSchema: compareDesignsOutput,
      annotations: READ_ONLY,
    },
    async (input) => {
      try {
        allowed();
        const result = await db.forTenant(caller.orgId, (tx) =>
          compareDesigns(tx, caller.orgId, input),
        );
        return {
          content: [
            {
              type: "text" as const,
              text:
                result.summary +
                (result.differences.length === 0
                  ? ""
                  : `\n\nFirst difference: ${result.differences[0]?.key} — ` +
                    `normalized ${result.differences[0]?.normalized}, ` +
                    `flat ${result.differences[0]?.flat}.`),
            },
          ],
          structuredContent: result,
        };
      } catch (error) {
        return databaseError(error, `compare ${input.question}`);
      }
    },
  );
}

function boundedResult(text: string, data: Record<string, unknown>) {
  const result = { content: [{ type: 'text' as const, text }], structuredContent: data };
  checkPayloadSize(result);
  return result;
}

/** Turns a database failure into a result the model can retry or explain. */
function databaseError(error: unknown, what: string) {
  if (error instanceof OrderInputError) return { isError: true, content: [{ type: 'text' as const, text: error.message }], structuredContent: { error: 'invalid_order_or_access', summary: error.message } };
  const name = error instanceof Error ? error.name : "UnknownError";
  const message = error instanceof Error ? error.message : "Unknown database error";
  // Database errors can contain a DSN in unusual driver failures. Keep the
  // useful error text in logs while stripping any embedded credentials.
  const safeMessage = message.replace(
    /(postgres(?:ql)?:\/\/[^:\s/@]+:)[^@\s/]+(@)/gi,
    "$1[REDACTED]$2",
  );
  console.error("Sales tool failed", { what, name, message: safeMessage });

  if (error instanceof DatabaseUnavailableError) {
    return {
      isError: true,
      structuredContent: { error: 'database_unavailable' },
      content: [
        {
          type: "text" as const,
          text: "The sales database is not reachable right now, try again",
        },
      ],
    };
  }

  return {
    isError: true,
    structuredContent: { error: 'request_failed' },
    content: [
      {
        type: "text" as const,
        text:
          "That question could not be answered. Try a narrower date range, " +
          "or a different approved question.",
      },
    ],
  };
}
