/**
 * The three read-only sales tools.
 *
 * They share one shape: verify nothing about identity here (the caller was
 * resolved before this module ran), run a fixed question or a fixed catalog
 * read, and return a short text answer plus structured content. A database
 * failure is a recoverable `isError` result, not a thrown exception.
 */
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
        const result = await describeSchema(db);
        return {
          content: [{ type: "text" as const, text: result.summary }],
          structuredContent: result,
        };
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
        const result = await runBusinessQuestion(db, caller.orgId, input);
        return {
          content: [{ type: "text" as const, text: result.summary }],
          structuredContent: result,
        };
      } catch (error) {
        return databaseError(error, `answer ${input.question}`);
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
        const result = await compareDesigns(db, caller.orgId, input);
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

/** Turns a database failure into a result the model can retry or explain. */
function databaseError(error: unknown, what: string) {
  if (error instanceof DatabaseUnavailableError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: "The sales database is not reachable right now, try again",
        },
      ],
    };
  }

  const message = error instanceof Error ? error.message : String(error);
  console.error("Sales tool failed", { what, message });

  return {
    isError: true,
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
