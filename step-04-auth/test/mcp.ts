/**
 * The small JSON-RPC client the tests share.
 *
 * Every test goes through `/mcp` over the wire rather than calling the
 * modules in `src/` directly, because the thing worth testing is the contract
 * a client sees: the tool list, the resource list, the schemas, the
 * structured content and the error codes.
 *
 * From step 04 that contract includes a bearer token. Rather than make every
 * test file run the OAuth flow, this module signs one default user in the
 * first time a request is sent, and attaches their token from then on. A test
 * that needs a *different* person — the whole point of the isolation tests —
 * passes their connection to `as()`.
 */

import { applyD1Migrations, env, SELF } from "cloudflare:test";

import { connect, ORIGIN, type Connection } from "./oauth.ts";

export const MCP_URL = `${ORIGIN}/mcp`;
export const PROTOCOL_VERSION = "2026-07-28";

let nextId = 1;

/**
 * The default signed-in user, created once per test file.
 *
 * The D1 migrations are applied here too, because the tables have to exist
 * before anyone can sign up, and every route through this module needs them.
 */
let defaultConnection: Promise<Connection> | undefined;

export function defaultUser(): Promise<Connection> {
  defaultConnection ??= (async () => {
    await applyD1Migrations(env.AUTH_DB, env.TEST_MIGRATIONS);

    return connect({
      email: "rep@karachifoods.example",
      password: "correct-horse-battery",
      name: "Ayesha the rep",
    });
  })();

  return defaultConnection;
}

/** Sends the next request as someone else. Returns a client bound to them. */
export function as(connection: Connection) {
  const token = connection.accessToken;

  return {
    send: (method: string, params: Record<string, unknown> = {}) =>
      send(method, params, token),
    call: (method: string, params: Record<string, unknown> = {}) =>
      call(method, params, token),
    callTool: (name: string, args: Record<string, unknown> = {}) =>
      call("tools/call", { name, arguments: args }, token),
  };
}

export function rpc(
  method: string,
  params: Record<string, unknown> = {},
  accessToken?: string,
) {
  return new Request(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(accessToken === undefined ? {} : { authorization: `Bearer ${accessToken}` }),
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
export async function send(
  method: string,
  params: Record<string, unknown> = {},
  accessToken?: string,
): Promise<any> {
  const token = accessToken ?? (await defaultUser()).accessToken;
  return readResult(await SELF.fetch(rpc(method, params, token)));
}

/** Sends one request and returns its result, throwing on a JSON-RPC error. */
export async function call(
  method: string,
  params: Record<string, unknown> = {},
  accessToken?: string,
): Promise<any> {
  const message = await send(method, params, accessToken);
  if (message.error !== undefined) {
    throw new Error(`JSON-RPC error from ${method}: ${JSON.stringify(message.error)}`);
  }
  return message.result;
}

export async function callTool(
  name: string,
  args: Record<string, unknown> = {},
  accessToken?: string,
) {
  return call("tools/call", { name, arguments: args }, accessToken);
}

/** Sends a raw request with whatever token (or none) a test wants to try. */
export async function sendRaw(
  method: string,
  params: Record<string, unknown> = {},
  accessToken?: string,
): Promise<Response> {
  const token = accessToken ?? (await defaultUser()).accessToken;
  return SELF.fetch(rpc(method, params, token));
}

/** Sends a request with no `Authorization` header at all. */
export async function sendUnauthenticated(
  method: string,
  params: Record<string, unknown> = {},
): Promise<Response> {
  return SELF.fetch(rpc(method, params));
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
