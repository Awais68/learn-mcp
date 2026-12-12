# Step 04 notes — Authorization with Better Auth and D1

**Live server:** _(fill in after deploy: `https://learn-mcp-step-04.<my-subdomain>.workers.dev/mcp`)_

**Project defence video:** _(fill in — step 04 is a milestone, so this is required)_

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
`@better-auth/mcp`, `@better-auth/oauth-provider`. The MCP SDK stays at
`2.4.0` and `agents` at `0.34.1`, the same versions as step 03.

67 tests, all through `/mcp` inside workerd.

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

Notes are keyed `org:<orgId>:user:<userId>:note:<account-slug>:<uuid>`, and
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

### The note key keeps the account slug

The README writes the key as `org:<orgId>:user:<userId>:note:<noteId>`. Mine
is `org:<orgId>:user:<userId>:note:<account-slug>:<uuid>`, because KV has no
secondary indexes and filtering by account has to be a prefix scan. The note
id the model sees is the composite `<account-slug>:<uuid>`, so the key is
still `…:note:<noteId>` — the id just has two parts. Carried over from step
02.

### The prompt's arguments are `account` and `kind`, not `tag`

Carried over from step 03. This server's notes have no tags, so a `tag`
argument would offer a filter the server could not honour. `account` is what
reps actually narrow by, and `kind` is the fixed label closest to the word
"tag".

### Dynamic Client Registration, not Client ID Metadata Documents

The 2026-07-28 spec prefers Client ID Metadata Documents. Better Auth
1.7.29 supports them, but only through a separate `@better-auth/cimd`
plugin composed alongside `mcp()`, configured with
`metadataProfile: "mcp-2026-07-28"` and an application-owned
metadata-resource transport. That package is not a dependency of this step,
so the server offers Dynamic Client Registration instead, which the spec
still allows and which both Claude and ChatGPT support. CIMD is a future
upgrade, not a thing I have ruled out.

### No CORS

`/mcp` and the discovery documents have no CORS headers and no `OPTIONS`
handler. Claude and ChatGPT reach them server-to-server with a bearer token,
not from a browser, and there are no cookies involved in an MCP request, so
there is nothing for CORS to permit. I will add explicit CORS only if a
browser-based client ever needs it.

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
npm test                          # 67 tests in workerd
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

- claude.ai / Claude Desktop: _(fill in)_
- ChatGPT (custom MCP server): _(fill in)_

Screenshots go in this folder as `claude.png` and `chatgpt.png`, showing
signing in and reading my own notes in each client.
