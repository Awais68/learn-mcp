import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const MCP_URL = "https://example.com/mcp";
const PROTOCOL_VERSION = "2026-07-28";

/** Builds one JSON-RPC `tools/call` request for this server. */
function callTool(id: number, name: string, args: Record<string, unknown>) {
  return new Request(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      // Streamable HTTP clients accept either a JSON reply or an SSE stream.
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name,
        arguments: args,
        // Since 2026-07-28 there is no handshake: every request carries the
        // protocol version and the client's capabilities in `_meta`.
        _meta: {
          "io.modelcontextprotocol/protocol-version": PROTOCOL_VERSION,
          "io.modelcontextprotocol/client-info": {
            name: "statelessness-test",
            version: "1.0.0",
          },
        },
      },
    }),
  });
}

/** Reads a JSON-RPC result from either a JSON body or an SSE stream. */
async function readResult(response: Response): Promise<any> {
  const text = await response.text();
  const contentType = response.headers.get("content-type") ?? "";

  if (contentType.includes("text/event-stream")) {
    // Take the last `data:` line, which carries the response message.
    const lines = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice("data:".length).trim());
    const last = lines.at(-1);
    if (last === undefined) {
      throw new Error(`No SSE data frame in response: ${text}`);
    }
    return JSON.parse(last);
  }

  return JSON.parse(text);
}

describe("the server keeps no state between requests", () => {
  it("answers 20 concurrent greet calls each with its own name", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `Tester-${i}`);

    // All 20 in flight at once: if anything about a request were held in
    // module scope, these would interfere with each other.
    const responses = await Promise.all(
      names.map((name, i) => SELF.fetch(callTool(i + 1, "greet", { name }))),
    );

    const results = await Promise.all(responses.map(readResult));

    results.forEach((result, i) => {
      const name = names[i]!;

      expect(responses[i]!.ok, `request ${i} failed`).toBe(true);
      expect(result.error, `request ${i} returned an error`).toBeUndefined();

      // Each reply must carry its OWN name, and no other request's.
      expect(result.result.structuredContent).toEqual({
        name,
        greeting: `Hello, ${name}! Welcome to Stockroom.`,
      });
      expect(result.result.content[0].text).toBe(
        `Hello, ${name}! Welcome to Stockroom.`,
      );

      // The reply is matched to its request by JSON-RPC id.
      expect(result.id).toBe(i + 1);
    });

    // Belt and braces: 20 distinct greetings, not 20 copies of one.
    const greetings = new Set(
      results.map((r) => r.result.structuredContent.greeting),
    );
    expect(greetings.size).toBe(20);
  });
});

describe("get_time", () => {
  it("returns the time in a named zone", async () => {
    const response = await SELF.fetch(
      callTool(100, "get_time", { timezone: "Asia/Karachi" }),
    );
    const result = await readResult(response);

    expect(result.error).toBeUndefined();
    expect(result.result.isError).toBeFalsy();
    expect(result.result.structuredContent.timezone).toBe("Asia/Karachi");
    expect(result.result.structuredContent.iso).toMatch(
      /^\d{4}-\d{2}-\d{2}T/,
    );
  });

  it("defaults to UTC when no zone is given", async () => {
    const response = await SELF.fetch(callTool(101, "get_time", {}));
    const result = await readResult(response);

    expect(result.error).toBeUndefined();
    expect(result.result.structuredContent.timezone).toBe("UTC");
  });

  it("returns a recoverable error for an unknown zone", async () => {
    const response = await SELF.fetch(
      callTool(102, "get_time", { timezone: "Mars/Olympus_Mons" }),
    );
    const result = await readResult(response);

    expect(result.result.isError).toBe(true);
    expect(result.result.content[0].text).toContain("Mars/Olympus_Mons");
  });
});

describe("tools/list", () => {
  it("advertises both tools", async () => {
    const response = await SELF.fetch(
      new Request(MCP_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 200,
          method: "tools/list",
          params: {
            _meta: {
              "io.modelcontextprotocol/protocol-version": PROTOCOL_VERSION,
            },
          },
        }),
      }),
    );
    const result = await readResult(response);

    const names = result.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("greet");
    expect(names).toContain("get_time");
  });
});
