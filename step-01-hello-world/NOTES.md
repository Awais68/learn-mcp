# Step 01 notes

**Live MCP endpoint:** https://learn-mcp-step-01.asnexatechnologies.workers.dev/mcp

Worker name: `learn-mcp-step-01` · Deployed: 2026-12-03 · Version `8f6ce173-4eed-4942-b81a-ae0d47cfe336`

---

## What this is

A remote MCP server with two tools, running on Cloudflare Workers and reachable
over Streamable HTTP at `/mcp`. There is no auth yet — anyone with the URL can
call it, which is fine for a hello-world step and is the first thing step 04
fixes.

| Tool | Input | What it does |
| --- | --- | --- |
| `greet` | `name` (required, 1–100 chars) | Returns `Hello, <name>! Welcome to Stockroom.` |
| `get_time` | `timezone` (optional IANA name) | Returns the current date and time, UTC if no zone is given |

Both tools are read-only (`readOnlyHint: true`, `openWorldHint: false`) and
return a short text summary plus `structuredContent` that matches a declared
`outputSchema`, so a client can use the data without parsing prose.

## Why it is built this way

**Why remote, not local.** A local (stdio) server only runs on one computer.
claude.ai in a browser and ChatGPT can't reach it. A remote server has a URL,
so every client and every user can use the same deployment — which is the only
shape that can serve a paying client.

**Why stateless.** The 2026-07-28 MCP spec removed protocol sessions and the
`initialize` handshake. Every request carries its own protocol version and
client capabilities in `_meta`. That means any copy of the Worker can answer
any request, like an ordinary web service behind a load balancer.

The code keeps this honest by separating two lifetimes:

- `createMcpHandler(createServer)` runs **once**, when the Worker starts.
- `createServer()` runs **on every request**, building a fresh `McpServer`.

So module scope holds only the handler and the factory function. Nothing
derived from a request is stored there. If `McpServer` were instead built once
at module scope, every request in that Worker instance would share one server
object and its tool closures — under concurrent load, one user's data could
surface in another user's reply. Anything that genuinely must outlive a request
belongs in KV, D1, Neon or a Durable Object, never in memory.

`test/statelessness.test.ts` proves this: it fires 20 concurrent `greet` calls
with 20 different names and asserts each reply carries its own name, matched by
JSON-RPC id, with 20 distinct greetings.

**Why `get_time` returns an error instead of throwing.** An unknown time zone
comes back as `isError: true` with text naming the bad value and giving
examples of good ones. The model can read that and retry. A thrown exception
would just be an opaque failure.

## How to run it

All commands run from inside `step-01-hello-world/`.

```bash
npm install
npm run dev        # local Worker on http://localhost:8787/mcp
npm test           # 5 tests in the workerd runtime
npm run typecheck  # wrangler types && tsc (type-check only, no emit)
npm run deploy     # wrangler deploy
```

`GET /mcp` returns **405 Method Not Allowed** — that is correct, the endpoint
only accepts POST. It is not a sign the server is broken.

### Inspecting it by hand

```bash
npx @modelcontextprotocol/inspector
```

Then set transport **Streamable HTTP** and the URL to `http://localhost:8787/mcp`
(or the live URL above), and click Connect → List Tools.

Or straight with curl:

```bash
curl -s -X POST http://localhost:8787/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call",
       "params":{"name":"greet","arguments":{"name":"Awais"},
       "_meta":{"io.modelcontextprotocol/protocol-version":"2026-07-28"}}}'
```

Replies come back as a one-line Server-Sent Event (`event: message` then
`data: {...}`), not a bare JSON body. That is normal for Streamable HTTP.

## Things worth remembering

- **The SDK package is `@modelcontextprotocol/server`**, not
  `@modelcontextprotocol/sdk`. That older name is the v1 SDK. `agents@0.34.1`
  peer-requires `@modelcontextprotocol/server` at exactly `2.4.0`, so the
  version in the Cloudflare docs example (`2.3.1`) does not match.
- **`createMcpHandler` routes itself.** `options.route` defaults to `/mcp`, so
  the Worker needs no path checks. It also needs no Durable Objects, no
  migrations and no `nodejs_compat` flag — all of which the deprecated
  `McpAgent` class did need.
- **Don't export the handler as the default export.** Wrangler treats a bare
  function default export as a `WorkerEntrypoint` class, so it goes inside
  `export default { fetch }`.
- **Raw-shape input schemas are deprecated** in SDK v2. Use
  `inputSchema: z.object({ ... })`, not `inputSchema: { field: z.string() }`.
- The test runner is `@cloudflare/vitest-plugin`. The older
  `@cloudflare/vitest-pool-workers` is renamed and frozen, and its bundled
  `workerd` is too old to accept a current compatibility date.
- `npm audit` reports advisories in `sharp`, `undici`, `ws` and a nested `zod`.
  All are dev-only transitive dependencies of Wrangler and Vitest; none ship in
  the deployed Worker bundle. `npm audit fix --force` would break the pins.
