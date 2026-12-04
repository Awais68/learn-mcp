/**
 * The small JSON-RPC client the tests share.
 *
 * Every test goes through `/mcp` over the wire rather than calling the
 * modules in `src/` directly, because the thing worth testing is the contract
 * a client sees: the tool list, the resource list, the schemas, the
 * structured content and the error codes.
 */

import { SELF } from "cloudflare:test";

export const MCP_URL = "https://example.com/mcp";
export const PROTOCOL_VERSION = "2026-07-28";

let nextId = 1;

export function rpc(method: string, params: Record<string, unknown> = {}) {
  return new Request(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextId++,
      method,
      params: {
        ...params,
        // Since 2026-07-28 there is no handshake: every request carries the
        // protocol version and the client's info in `_meta`.
        _meta: {
          "io.modelcontextprotocol/protocol-version": PROTOCOL_VERSION,
          "io.modelcontextprotocol/client-info": { name: "notes-test", version: "1.0.0" },
        },
      },
    }),
  });
}

/** Reads a JSON-RPC result from either a JSON body or an SSE stream. */
export async function readResult(response: Response): Promise<any> {
  const text = await response.text();
  if ((response.headers.get("content-type") ?? "").includes("text/event-stream")) {
    const last = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice("data:".length).trim())
      .at(-1);
    if (last === undefined) throw new Error(`No SSE data frame: ${text}`);
    return JSON.parse(last);
  }
  return JSON.parse(text);
}

/** Sends one request and returns the whole JSON-RPC message, errors included. */
export async function send(method: string, params: Record<string, unknown> = {}): Promise<any> {
  return readResult(await SELF.fetch(rpc(method, params)));
}

/** Sends one request and returns its result, throwing on a JSON-RPC error. */
export async function call(method: string, params: Record<string, unknown> = {}): Promise<any> {
  const message = await send(method, params);
  if (message.error !== undefined) {
    throw new Error(`JSON-RPC error from ${method}: ${JSON.stringify(message.error)}`);
  }
  return message.result;
}

export async function callTool(name: string, args: Record<string, unknown> = {}) {
  return call("tools/call", { name, arguments: args });
}

/** Deletes every note, so each test starts from a known store. */
export async function clearNotes() {
  for (;;) {
    const result = await callTool("list_notes", { limit: 50 });
    const notes: Array<{ id: string }> = result.structuredContent.notes;
    if (notes.length === 0 && result.structuredContent.nextCursor === null) return;
    for (const note of notes) {
      await callTool("delete_note", { id: note.id, confirm: true });
    }
    if (result.structuredContent.nextCursor === null) return;
  }
}
