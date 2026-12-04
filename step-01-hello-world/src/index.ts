/**
 * Step 01: a minimal remote MCP server for Stockroom.
 *
 * Two lifetimes matter here, and keeping them apart is the whole point of
 * this step:
 *
 *   - `handler` is built ONCE, when the Worker starts (module scope).
 *   - `createServer` runs on EVERY request, building a fresh `McpServer`.
 *
 * The 2026-07-28 MCP spec removed protocol sessions, so nothing about a
 * request may survive it. Any copy of this Worker can answer any request,
 * exactly like an ordinary web service behind a load balancer. Anything that
 * must outlive a single call belongs in a store (KV, D1, Neon, a Durable
 * Object) — never in module scope, and never in memory.
 */

import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

/** Schema for `greet`'s arguments. Tight on purpose: the model reads this. */
const greetInput = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe("The name of the person to greet, for example \"Ayesha\"."),
});

/** What `greet` returns alongside its text summary. */
const greetOutput = z.object({
  greeting: z.string().describe("The greeting that was produced."),
  name: z.string().describe("The name that was greeted."),
});

const getTimeInput = z.object({
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe(
      "Optional IANA time zone name, for example \"Asia/Karachi\" or " +
        "\"America/New_York\". Defaults to UTC when omitted.",
    ),
});

const getTimeOutput = z.object({
  timezone: z.string().describe("The IANA time zone the time is given in."),
  iso: z.string().describe("The current instant as an ISO 8601 timestamp (UTC)."),
  formatted: z.string().describe("The current date and time in that zone."),
});

/**
 * Formats `instant` in `timeZone`, or returns null if the zone is not a name
 * this runtime knows. We test the zone by using it, because that is the only
 * reliable check: the set of valid IANA names is decided by the runtime.
 */
function formatInZone(instant: Date, timeZone: string): string | null {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      dateStyle: "full",
      timeStyle: "long",
    }).format(instant);
  } catch {
    return null;
  }
}

/**
 * Builds one MCP server for one request.
 *
 * The handler calls this per request, so each request gets its own server
 * instance and its own tool closures. Note that it takes no arguments and
 * reads no outer mutable state — there is nothing here for one request to
 * leak into the next.
 */
function createServer(): McpServer {
  const server = new McpServer(
    {
      name: "stockroom-hello",
      version: "0.1.0",
    },
    {
      instructions:
        "A minimal demonstration server for Stockroom. Use `greet` to " +
        "produce a greeting for a named person, and `get_time` to read the " +
        "current date and time, optionally in a given IANA time zone.",
    },
  );

  server.registerTool(
    "greet",
    {
      title: "Greet a person",
      description:
        "Returns a short, friendly greeting for the given name. Use this " +
        "when the user asks to greet, welcome or say hello to someone.",
      inputSchema: greetInput,
      outputSchema: greetOutput,
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}! Welcome to Stockroom.`;

      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting, name },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Returns the current date and time. Pass an IANA time zone name " +
        "such as \"Asia/Karachi\" to get the time there; without one the " +
        "time is returned in UTC.",
      inputSchema: getTimeInput,
      outputSchema: getTimeOutput,
      annotations: {
        readOnlyHint: true,
        // The clock moves, so the same call does not give the same answer.
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ timezone }) => {
      const now = new Date();
      const zone = timezone ?? "UTC";
      const formatted = formatInZone(now, zone);

      // A recoverable error the model can act on: it names the bad value and
      // says what a good one looks like, rather than throwing something opaque.
      if (formatted === null) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text:
                `"${zone}" is not a time zone I recognise. Use an IANA name ` +
                `such as "Asia/Karachi", "Europe/London" or "UTC".`,
            },
          ],
        };
      }

      return {
        content: [{ type: "text", text: `It is ${formatted}.` }],
        structuredContent: {
          timezone: zone,
          iso: now.toISOString(),
          formatted,
        },
      };
    },
  );

  return server;
}

/**
 * Built once, at module scope. `createMcpHandler` serves the route itself —
 * `/mcp` by default — so this Worker needs no path checks of its own.
 */
const handler = createMcpHandler(createServer);

// Exported as an object with a `fetch` method, not as the bare handler:
// Wrangler treats a function default export as a `WorkerEntrypoint` class.
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
