# Step 04 notes — Authorization with Better Auth and D1

**Live `/mcp` URL:** TODO

**Project defence video link:** TODO

Worker: `learn-mcp-step-04`. Bindings: KV `NOTES` (its own namespace, not
step 03's) and D1 `AUTH_DB` (`learn-mcp-step-04-auth`). Secrets:
`BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`, set with `wrangler secret put`
and kept locally in `.dev.vars`. Only `.dev.vars.example` is committed.

## What this step adds

Step 03's notes server had no idea who was calling. Now nothing is served
until a token has been verified and the membership behind it re-read, and
every note lives under the caller's own company and user id.

| Piece | Where |
| --- | --- |
| Better Auth config, OAuth provider, organization plugin | `src/auth.ts` |
| The verified caller, and the per-request membership re-check | `src/tenant.ts` |
| What each role may do | `src/roles.ts` |
| The `/mcp` gate, discovery routing, tool registration | `src/index.ts` |
| KV keys scoped to company and user | `src/notes.ts` |
| The `/login` and `/consent` pages | `src/pages.ts` |
| Better Auth's D1 schema | `migrations/0001_better_auth.sql` |

New dependencies, all pinned at `1.7.29`: `better-auth`, `@better-auth/core`,
`@better-auth/cimd`, `@better-auth/mcp`, `@better-auth/oauth-provider`. The MCP
SDK stays at `2.4.0` and `agents` at `0.34.1`, the same versions as step 03.

90 tests, all inside workerd: the `/mcp` suite, plus CIMD fetch diagnostics,
redirect validation and a real authorization request driven with an injected
metadata transport.

## How a request gets its identity

One gate, in `serveMcp`, in this order:

1. `requireMcpAuth` (from `@better-auth/mcp`) verifies the bearer token
   against this server's own JWKS: signature, issuer, audience and expiry,
   plus the `mcp` scope. No token or a bad one never reaches my code — it
   gets a 401 with the `WWW-Authenticate` challenge that tells the client
   where to sign in.
2. `resolveCaller` reads `sub` and `org_id` off the verified token and then
   **re-reads the membership row in D1**. If the person has been removed from
   the company, or the token names a company that is no longer theirs, the
   request is refused with a 403 before any note is touched. The role on the
   `Caller` is the database's role, not the token's `org_role` claim, so a
   demotion takes effect on the person's next call instead of whenever their
   token happens to expire.
3. Only then does the MCP handler run, with the caller attached to the
   request's auth info. `createServer` closes over that one caller, so the
   four note tools, `resources/list`, `resources/read`, both completion
   callbacks, the `summarize_notes` prompt and the list-changed notification
   are all scoped without a single "is this mine?" branch in a handler.

The company is a signed `org_id` claim, written by the authorization server
when it issues the token. **No tool, resource, prompt or completion takes a
user or company argument.** That is the decision I would defend: the company
cannot be asserted by the caller, so there is nothing to spoof.

## Tenant isolation, and what proves it

Notes are keyed `org:<orgId>:user:<userId>:note:<noteId>` where `noteId` is a
UUID, and
every key is built by a helper from the caller's scope. A note belonging to
someone else is at an address this request never forms, so a guessed or
copied note id reads as "not found" rather than as someone else's data.

`test/isolation.test.ts`:

- user B in company B cannot list, read, delete or discover user A's note;
- B cannot read or complete a guessed `note://` URI from A;
- the prompt and the account completion show B nothing of A's accounts;
- a user removed from their company mid-session loses access to their own
  notes on the next call;
- a colleague **in the same company** still cannot read another member's
  note through any surface — the `user:` segment is a boundary too, not just
  `org:`;
- a `member` gets a clear refusal from `list_company_members`, and the same
  token works once an admin promotes them.

`test/auth.test.ts` also proves two people in two companies get two
different `org_id`s, that a tampered token is refused, and that a token stops
working the moment the membership behind it goes away.

## Decisions and deviations

### `owner` as well as `member` and `admin`

The bootcamp README describes two roles. Better Auth's organization plugin
gives whoever creates a company the `owner` role, and since a first sign-in
creates the user's personal company, `owner` is the role I hold myself. Rather
than fight the library, `src/roles.ts` treats `owner` as "admin and then
some": both are in the `ADMIN_ROLES` set, and `member` is not.

### The prompt's arguments are `account` and `kind`, not `tag`

Carried over from step 03. This server's notes have no tags, so a `tag`
argument would offer a filter the server could not honour. `account` is what
reps actually narrow by, and `kind` is the fixed label closest to the word
"tag".

### Client ID Metadata Documents, with Dynamic Client Registration as fallback

The 2026-07-28 spec prefers Client ID Metadata Documents. `src/auth.ts` now
composes `cimd()` from `@better-auth/cimd` alongside `mcp()`, with
`metadataProfile: "mcp-2026-07-28"` so the profile's extra requirements are
enforced: a client's metadata document must carry `client_name` and
`redirect_uris`. The plugin adds
`client_id_metadata_document_supported: true` to the authorization-server
metadata, which is the flag a client checks before using an HTTPS URL as its
`client_id`.

`allowDynamicClientRegistration` stays on. The spec still allows DCR, and both
Claude and ChatGPT can fall back to it, so the discovery document keeps its
`registration_endpoint` beside the CIMD flag.

The CIMD transport wraps the Workers runtime's `fetch`: it forces
`redirect: "manual"`, logs and rejects 301/302/303/307/308 responses, and
distinguishes network failures, other non-200 statuses, invalid JSON and a
`client_id` that does not exactly match the fetched URL. HTTP 304 is allowed.
It never logs headers or tokens. The CIMD plugin validates the client URL
(HTTPS, public host, no dot segments, no credentials, no fragment), validates
the metadata schema and redirect list, and the authorize endpoint checks the
requested callback against that list. Tests inject a stub transport so the
flow runs without outbound network access.

### CORS

`/mcp` sends no CORS headers and has no `OPTIONS` handler. The endpoint is
used by the supported clients through their connector backends, so browser
cross-origin access is not required.

## Known risks and limits

### The registration endpoint is open

Dynamic Client Registration happens before anybody has signed in, so there
is no credential to present:
`allowUnauthenticatedClientRegistration: true` is what makes the spec's flow
work. It does mean anyone can register a client and create a row. Nothing in
this step rate-limits it or prunes stale clients. Step 16 is where that
belongs; until then this is a known, accepted risk rather than an oversight.

### One company per user

`findMembership` looks a user up by id alone and takes their oldest
membership, then checks it against the token's `org_id`. That is correct while
every user has exactly one company, which is true in this step. A user who
belonged to two companies could only ever use the older one. Step 07's tenant
module is where this is retired.

### The Better Auth instance is cached per isolate

`cachedAuth` in `src/index.ts` is built once per isolate instead of per
request, because constructing it costs a D1 round trip for the signing keys.
It holds configuration and keys, not anybody's data: every request still
verifies its own token and re-reads its own membership row. It is the one
piece of module-scope state in the Worker, and I am comfortable with it for
that reason.

### No email verification

`requireEmailVerification` is off. The Worker has nothing to send mail with,
and this step is about authorization rather than deliverability. A real
client server turns it on.

## How to run it

```bash
cd step-04-auth
npm install
cp .dev.vars.example .dev.vars    # then fill in your own values
npx wrangler d1 migrations apply learn-mcp-step-04-auth --local
npm run dev                       # http://localhost:8787/mcp
npm test                          # 90 tests in workerd
npm run typecheck
```

To deploy:

```bash
npx wrangler secret put BETTER_AUTH_SECRET     # openssl rand -base64 32
npx wrangler secret put BETTER_AUTH_URL        # the deployed origin, no trailing slash
npx wrangler d1 migrations apply learn-mcp-step-04-auth --remote
npm run deploy
```

## Client testing

- claude.ai / Claude Desktop: TODO
- ChatGPT (custom MCP server): TODO

Screenshots: `claude.png` TODO; `chatgpt.png` TODO. Save screenshots in this
folder after testing; do not add placeholder image files.

## Troubleshooting connections

1. Close the page and reconnect from the Connectors page.
2. Disable VPN, ad-blockers and privacy extensions, or try an Incognito window.
3. Disconnect any stale or half-finished connection, then reconnect.
4. Wait a few minutes and retry, since network errors are often temporary.
5. If it still fails, send support the exact error message and the service name.

Connectors already connected (for example the finance connector) are not
affected by this error.
