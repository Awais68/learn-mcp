# Step 07: Multi-Tenancy

**MCP server URL:** https://learn-mcp-step-07.asnexatechnologies.workers.dev/mcp

Connected in ChatGPT as a custom connector (`learn-mcp-step-07`). Screenshot:

![ChatGPT connected to learn-mcp-step-07](./chat.png)

## What this step adds

Step 6 had one database and one set of data. Step 7 makes the server multi-tenant:

- Every company (organization) gets isolated data. One tenant cannot see another tenant's rows.
- Tenants live on two kinds of databases: a shared one (`HYPERDRIVE`) and an enterprise one (`ENTERPRISE_HYPERDRIVE`).
- Postgres Row-Level Security (RLS) enforces isolation in the database itself, not just in app code.
- Roles (owner, admin, member) control who can manage members and company settings.

## Architecture

| Piece | Resource |
|---|---|
| Worker | `learn-mcp-step-07` on workers.dev |
| Auth + tenants | D1 `learn-mcp-step-07-auth` (binding `AUTH_DB`) |
| Settings cache | KV (binding `SETTINGS_KV`) |
| Shared tenant data | Neon via Hyperdrive `learn-mcp-step-07-shared` (binding `HYPERDRIVE`) |
| Enterprise tenant data | Neon via Hyperdrive `learn-mcp-step-07-enterprise` (binding `ENTERPRISE_HYPERDRIVE`) |
| Secrets | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` |

Auth is Better Auth with the organization and OAuth plugins. D1 holds the user, session, organization, member, invitation and OAuth tables, plus the app's `tenants` table.

## Tools (12)

Read-only (8): `describe_schema`, `answer_business_question`, `compare_designs`, `list_orders`, `get_sales_summary`, `list_my_companies`, `list_company_members`, `get_company_settings`.

Write (4): `create_order`, `invite_member`, `remove_member`, `update_company_settings`.

All company-specific tools are scoped to the authenticated company. Member management and settings changes need the owner or admin role.

## Tests

`npm test` runs 82 tests against the real Neon databases (about 87 seconds), and all pass. They cover:

- RLS isolation: reads, updates and deletes on another tenant's rows affect 0 rows.
- Fail-closed: a query with no tenant set returns 0 rows on every business table.
- Catalog checks: every table has forced RLS, every policy has both `qual` and `with_check`, there are no SECURITY DEFINER functions or non-invoker views, and the connector role has no TRUNCATE privilege.

Tests need network access to Neon, so they fail in a sandbox with no internet (`EAI_AGAIN`).

## Deploy steps (what I actually did)

1. Create Hyperdrive configs (connection strings read from `.dev.vars`, never printed):
   `npx wrangler hyperdrive create learn-mcp-step-07-shared --connection-string="$SHARED"`
   `npx wrangler hyperdrive create learn-mcp-step-07-enterprise --connection-string="$ENTERPRISE"`
2. Create KV: `npx wrangler kv namespace create learn-mcp-step-07-kv`
3. Create D1: `npx wrangler d1 create learn-mcp-step-07-auth`
4. Put the IDs into `cloudflare.config.ts`. Keep the code's binding names (`SETTINGS_KV`, `AUTH_DB`, `HYPERDRIVE`, `ENTERPRISE_HYPERDRIVE`), not the names Wrangler suggests.
5. Apply D1 migrations:
   `npx wrangler d1 execute learn-mcp-step-07-auth --remote --file=migrations/0001_better_auth.sql`
   `npx wrangler d1 execute learn-mcp-step-07-auth --remote --file=migrations/0002_tenants.sql`
6. Set `BETTER_AUTH_URL` in `.env.production` to the live workers.dev URL.
7. Deploy: `npm run deploy -- --secrets-file .env.production`, then delete `.env.production`.
8. Smoke test: `/mcp` returns `401` without a token, which is correct for an OAuth-protected server.

## Problems I hit

- `BETTER_AUTH_URL` still had a placeholder subdomain. The fix was to use the real workers.dev subdomain.
- `npm test` failed with `EAI_AGAIN` inside the agent sandbox. It passes in a normal terminal.
- Deploy failed with error 10021 because `AUTH_DB` had no `database_id`. The fix was to create the D1 database and set its ID.
- A new D1 database is empty, so both migrations had to be applied before login worked.
- A new tenant starts with no customers, products or orders. Seed data does not carry over from another tenant.

## Lessons

- Prompts for the agent go in the agent's chat box, not the terminal.
- `cmd | tail` shows nothing until the command finishes, so a slow test looks like a hang.
- Resource IDs (Hyperdrive, KV, D1) are safe to share. Connection strings and secrets are not.
- Isolation belongs in the database (RLS), so a bug in app code cannot leak another tenant's data.

## Test Results

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test` (82 tests, real Neon) | PASS (82 pass, 0 fail) |
| Deploy to workers.dev | PASS |
| `/mcp` without token | 401 (expected) |
| ChatGPT connector connects and lists tools | PASS (12 tools) |
| `list_my_companies` / `get_company_settings` as owner | PASS (role: Owner) |
| Organization overview on a new tenant | 0 customers, products and orders (tenant has no seed data) |
| Seed data loaded for tenant | TODO |
| `list_orders`, `get_sales_summary`, `answer_business_question` with data | TODO |
| Second account sees none of the first tenant's data | TODO |
| Member role is blocked from `invite_member`, `remove_member`, `update_company_settings` | TODO |
| Enterprise tenant reads from the enterprise database | TODO |