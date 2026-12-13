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
        "Shows the tables, columns, keys and relationships in Stockroom's " +
        "sales database. Use this before answering a data question, or when " +
        "the rep asks what data is available. Every business table is " +
        "scoped to the signed-in company; the answer never includes another " +
        "company's rows, and no company argument exists.",
      inputSchema: describeSchemaInput,
      outputSchema: describeSchemaOutput,
      annotations: READ_ONLY,
    },
    async ({ includeStaging }) => {
      try {
        const result = await describeSchema(db, includeStaging);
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
        "company's data. Choose a `question` and pass its fields; the server " +
        "runs a fixed, parameterised SQL statement, so you never write SQL. " +
        "The questions are: monthly_revenue (from, to), top_products " +
        "(from, to, limit), top_customers (from, to, limit), " +
        "revenue_by_category (from, to), average_order_value (from, to), " +
        "orders_per_month (year), customer_order_history (email, limit), " +
        "product_sales (productName, from, to), customers_by_city (from, to, " +
        "limit) and repeat_customers (from, to, minOrders). Dates are " +
        "inclusive YYYY-MM-DD, and a range is at most 24 months. Money comes " +
        "back as an exact decimal string; counts are numbers. If no approved " +
        "question fits, say so and use describe_schema to suggest what data " +
        "exists. Never invent a number.",
      inputSchema: answerBusinessQuestionInput,
      outputSchema: answerBusinessQuestionOutput,
      annotations: READ_ONLY,
    },
    async (input) => {
      try {
        const result = await runBusinessQuestion(db, caller.orgId, input);
        return {
          content: [{ type: "text" as const, text: answerText(result) }],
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
        "Answers top_products, top_customers or monthly_revenue from both " +
        "the messy flat import and the normalized tables, then reports where " +
        "they differ and which insert, update, delete and duplicate anomalies " +
        "the flat design shows. Use it when the rep asks why the normalized " +
        "schema is worth the extra tables. Read-only: it never changes the " +
        "data. Pass from and to as inclusive YYYY-MM-DD dates (at most 24 " +
        "months); limit picks how many ranked rows to compare.",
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

function answerText(result: QuestionResult): string {
  if (result.rows.length === 0) {
    return (
      `No rows matched ${result.question} for those parameters. ` +
      "Try a wider date range or check the name or email."
    );
  }

  const lines = result.rows.slice(0, 10).map((row) =>
    result.columns
      .map((column) => `${column.label}: ${row[column.key] ?? "—"}`)
      .join(" · "),
  );

  return (
    `${result.question}: ${result.rowCount} row` +
    `${result.rowCount === 1 ? "" : "s"}` +
    `${result.truncated ? " (more not shown)" : ""}\n` +
    lines.join("\n")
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
          text:
            "The business database is unavailable right now. " +
            "Nothing was changed; try again in a moment.",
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
