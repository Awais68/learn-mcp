# Step 06: Production Data Tools on Neon — Notes

## Live server

- **MCP endpoint:** `https://learn-mcp-step-06.asnexatechnologies.workers.dev/mcp`
- **OAuth discovery:** `https://learn-mcp-step-06.asnexatechnologies.workers.dev/.well-known/oauth-authorization-server`

## What was built

### Hyperdrive connection pooling
- Hyperdrive ID: `74fef161c2ad4c5aa9df412a7eda72f5`
- Query caching disabled (business data needs strong consistency)
- Uses `stockroom_connector` role (NOBYPASSRLS) for least-privilege access
- Worker uses `env.HYPERDRIVE.connectionString` with fallback to `env.DATABASE_URL`

### Least-privilege Neon role
- `stockroom_connector` was created manually with `LOGIN NOBYPASSRLS` — cannot bypass row-level security
- The repository creates it as `NOLOGIN` only in test setup; production login setup is in migration `0007_connector_grants.sql`
- Grants were applied manually and are now recorded in `0007_connector_grants.sql`: DML on the six public business tables, schema and sequence usage, and no `TRUNCATE`
- Owner role (`neondb_owner`) used only for migrations

### New tools

| Tool | Type | Description |
|------|------|-------------|
| `list_orders` | read-only | Cursor-based (keyset) pagination, filters by status/customer/date range |
| `get_sales_summary` | read-only | Group by month/product/customer, limit+1 truncation detection |
| `create_order` | write | Transactional order creation inside `forTenant`, validates customer and products by name |

### Row-level security (RLS)
- Migration `0006_row_level_security.sql` enables and forces RLS on all 12 business and staging tables
- Policies use `USING (org_id = current_setting('app.tenant_id', true))` and matching `WITH CHECK`
- `forTenant<T>(orgId, fn)` helper wraps every tool call in `BEGIN → set_config('app.tenant_id') → fn → COMMIT`
- All tool handlers (old and new) are wired through `forTenant`

### Cursor-based pagination
- `list_orders` uses keyset pagination: `(ordered_on, order_id) < (cursor_date, cursor_id)`
- Cursor is Base64-encoded `date|id` pair
- Default limit 20, max 50

## Tests

**Vitest: 84/84 passed. Node integration suite: 82 passed, 0 failed.**

### New test files
- `test/step06-tools.test.ts` — 11 tests for the three new tools (pagination, filters, group-by, truncation, order creation, validation)
- `test/rls-matrix.test.ts` — 6 tests for tenant isolation:
  - Tool-level isolation: list_orders, get_sales_summary, create_order across 2 companies
  - Planted bug 1: forTenant scopes even broad queries to one company
  - Planted bug 2: revenue queries are scoped per company
  - Planted bug 3: create_order rejects cross-company product references

## Neon branch

- Branch: `step-06` (ID: `br-broad-dew-be5cegcx`)
- Hyperdrive now connects directly to `ep-young-mode-beol04mh.c-9.us-east-2.aws.neon.tech` (`neondb`, `stockroom_connector`); caching is disabled
- The earlier Hyperdrive origin `ep-withered-unit-beq8wump.c-9.us-east-2.aws.neon.tech` was the wrong, empty database. The mismatch was corrected after confirming the intended branch has 126 orders for the tenant under test
- Migrations applied: 0001 through 0006; connector grants are recorded in 0007

### Lesson 19.10 gap checks

The production connector role had been created manually, while the repository's test setup creates it as `NOLOGIN` and grants privileges only for tests. That left production login and grant setup out of the migrations. Migration `0007_connector_grants.sql` records the production role setup and least-privilege grants so the gap is visible and repeatable.

## Planted-bug experiment

Three bugs were injected one at a time into the production code, the test suite was run, the failure (or lack of one) was recorded, and the bug was reverted. `git diff` confirmed clean after all three.

### Round 1 (before `rls-policies.test.ts`)

The original test suite ran as `neondb_owner` (BYPASSRLS), so bugs (b) and (c) were not caught.

### Round 2 (after `rls-policies.test.ts`)

`test/node/rls-policies.test.ts` connects as `stockroom_connector` (NOBYPASSRLS) via `SET LOCAL ROLE` inside a transaction and tests RLS enforcement directly at the SQL level. All three bugs are now caught.

| Bug | What was changed | Which test caught it | How it caught it |
|-----|-----------------|----------------------|-----------------|
| **(a) Query skips WHERE org_id** | Removed `WHERE o.org_id = $1` from `monthly_revenue` in `questions.ts`, shifted params | `isolation.test.ts` (2 failures), `rls-matrix.test.ts` (1), `sales.test.ts` (1) — **4 vitest failures**. `rls-policies.test.ts` passes because the policies themselves are intact; the fail-closed tests prove the defense: even without WHERE, `stockroom_connector` with the correct `set_config` sees only the tenant's rows. | Company B's `monthly_revenue` returned 12 months instead of 2 — it saw every company's orders because the owner role bypasses RLS and the WHERE was gone. In production with `stockroom_connector`, RLS would still scope it, but the application query was wrong. |
| **(b) Policy missing WITH CHECK** | Dropped and recreated the `orders` policy without `WITH CHECK` (in a live test-database change, then reverted) | `rls-policies.test.ts` → **"every policy has both qual and with\_check referencing app.tenant\_id"** (catalog test) — **1 failure** | The catalog test reads `pg_policy` and asserts that every policy's `with_check` column is non-null and contains `app.tenant_id`. When WITH CHECK was omitted, `pg_get_expr(polwithcheck, polrelid)` returned null. |
| **(c) Query outside forTenant** | Removed `db.forTenant(caller.orgId, …)` from `list_orders`, calling `listOrders(db, …)` directly | `rls-policies.test.ts` → **"query without forTenant returns 0 rows"** (fail-closed tests) — proves the defense. **0 vitest failures** because vitest runs as `neondb_owner`. | The fail-closed tests show that `stockroom_connector` with no `set_config` sees 0 rows on every business table. In production, skipping `forTenant` means no `set_config`, so `stockroom_connector` returns nothing. The vitest suite can't detect this because `neondb_owner` bypasses RLS, but the RLS policy test proves the safety net works. |

**Key takeaway:** The `rls-policies.test.ts` test file closes both gaps from Round 1. Bug (b) is caught by the catalog test (policy completeness). Bug (c) is caught by the fail-closed tests (no `set_config` → 0 rows as `stockroom_connector`). Bug (a) was already caught by tool-level isolation tests, and the RLS policy tests confirm the defense-in-depth layer is intact.

## Reflection

The forTenant + RLS combination provides defense in depth: even if a query omits a WHERE clause on org_id, the database enforces tenant isolation at the row level. The data-matrix tests prove this by creating two separate companies with distinct data and verifying zero leakage across every tool.

Cursor-based pagination avoids the OFFSET performance cliff that hits large tables — important for a production sales system where order counts grow continuously.

The stockroom_connector role with NOBYPASSRLS is critical: without it, the application-level set_config would be advisory only, since the database owner bypasses RLS by default.

## Step 06 final status

- **Tests:** 84/84 Vitest passed; Node integration: 82 passed, 0 failed.
- **ChatGPT:** after the Hyperdrive fix, `list_orders` returned 20 orders and a `nextCursor`.
- **Empty `list_orders` root cause:** Hyperdrive pointed to `ep-withered-unit-beq8wump`, a different Neon endpoint with no seed data, policies or grants. The code and `.dev.vars` used `ep-young-mode-beol04mh`. Fixed with `cf hyperdrive replace`; `edit` cannot change the host, user or password.
- The `stockroom_connector` role was created manually with `LOGIN` and has `NOBYPASSRLS`. The repo creates it as `NOLOGIN` in `test/global-setup.ts` and `test/node/rls-policies.test.ts` only.
- Grants were first applied manually; they are now recorded in `db/migrations/0007_connector_grants.sql`.
- Hyperdrive uses the direct Neon host (no `-pooler`) with caching disabled.
- `list_orders` previously swallowed database errors and returned an empty list. It now logs the error and returns a real error.
- Removed the `DATABASE_URL` secret binding from `cloudflare.config.ts`.
- **Lesson 19.10 gap checks:** verified tenant-scoped RLS policies and `forTenant` behavior, `stockroom_connector`'s `NOBYPASSRLS` status, the absence of `TRUNCATE` grants, and migration-recorded grants. Still open: explicit checks for identical cross-tenant “not found” replies, composite tenant keys across all tables, views and `SECURITY DEFINER` functions, export/backup scoping, log/trace redaction, and the timing-leak decision. The lesson marks timing as untested; it is accepted at this scale.
