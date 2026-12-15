# Step 07 work log

Updated 2026-12-15.

Phases 0 through 4 record earlier runs. Phase 6 contains the current verification results.

## Phase 0 — copy Step 06

**Gate: GREEN (historical run).** The implementation was copied, the Worker renamed to `learn-mcp-step-07`, and Phase 0 previously passed typecheck and the complete copied test suite (84 Vitest tests and 82 Node tests). The copied migration-count assertion was corrected from six to seven because seven numbered migrations exist. Step 06 source files remain untouched. A later audit removed copied ignored local environment files without reading or printing their contents. No Step 06 resource IDs are used: the Step 07 config has placeholders for its own Hyperdrive and D1 IDs.

## Phase 2 — tenant context and helpers

Plan: use the verified token's company and user, re-read current membership and role on every request, pass one context into the request-scoped MCP server, and test tenant helpers and input schemas. The context defaults to `shared` until the router phase. No manual credential input was needed for the DB-independent checks.

**Gate: PENDING-DB.** Typecheck passed. Unit/helper/schema tests passed. Postgres integration tests were skipped because the configured `TEST_DATABASE_URL` names `neondb`, not a disposable database ending in `_test`; the migration setup refused to reset it before connecting. No fallback to `DATABASE_URL` was used.

Commands and actual output:

```text
$ npm run typecheck
> learn-mcp-step-07@0.1.0 typecheck
> cf workers types && tsc
{
  "path": ".cloudflare/types/index.d.ts"
}
EXIT_CODE=0

$ npm test
> learn-mcp-step-07@0.1.0 test
> vitest run && node scripts/run-node-tests.mjs

 RUN  v4.1.12 .../step-07-multi-tenancy

 Test Files  3 passed | 1 skipped (4)
      Tests  6 passed | 1 skipped (7)
   Duration  547ms

Skipped 4 Postgres-dependent Node test files: TEST_DATABASE_URL is missing or its database name does not end in _test.
EXIT_CODE=0
```

The schema guard checks that tool input schemas contain no `org_id`, `orgId`, `user_id`, or `userId` property. The removed-member, demotion, forged-ID, and cross-company DB tests remain in the integration suite and run when a safe test database is configured.

## Manual checklist

1. Use a disposable Postgres database whose name ends in `_test` for database-backed tests. Phase 6 records the targets used in the latest runs.
2. Before the router's live DB migration check, create the enterprise Neon database and a separate Hyperdrive config; record their IDs only in local configuration.
3. Before any future deployment phase, provision the Step 07 D1 database and Step 07 Hyperdrive binding. The config contains placeholders and never points at Step 06 resources.

## Phase 3 — tenant router

Plan: persist each company's tier and allow-listed binding name in D1, default new companies to the shared binding, route the request-scoped database centrally, and add a numbered-migration runner for the shared and enterprise databases. Tool modules receive a database client and contain no tier branches. No live migration was run.

**Gate: PENDING-DB.** Typecheck and all DB-independent tests passed. The migration runner's two-target planning and the shared/enterprise route selection were tested with unit fakes. Live D1 routing, matching migration versions on Neon, and enterprise connectivity await the manual items below.

```text
$ npm run typecheck
> learn-mcp-step-07@0.1.0 typecheck
> cf workers types && tsc
{
  "path": ".cloudflare/types/index.d.ts"
}
EXIT_CODE=0

$ npm test
> learn-mcp-step-07@0.1.0 test
> vitest run && node scripts/run-node-tests.mjs

 RUN  v4.1.12 .../step-07-multi-tenancy

 Test Files  3 passed | 1 skipped (4)
      Tests  9 passed | 1 skipped (10)
   Duration  635ms

Skipped 4 Postgres-dependent Node test files: TEST_DATABASE_URL is missing or its database name does not end in _test.
EXIT_CODE=0
```

### Phase 3 manual checklist

1. Create a dedicated Neon database/project for the enterprise tenant and a Hyperdrive config for it. Add its URL as `ENTERPRISE_DATABASE_URL` in ignored `.dev.vars`; do not share the standard database URL.
2. Create a Step 07 shared Hyperdrive config and Step 07 D1 database; replace only the Step 07 placeholders in `cloudflare.config.ts` with those resource IDs. Step 06 IDs remain untouched.
3. Set the enterprise company's `tenants` row to `tier='enterprise'` and `database_binding_name='ENTERPRISE_HYPERDRIVE'` after its organization exists. New companies default to shared.
4. Once both safe databases exist, run `npm run db:migrate:all` and compare the reported applied migration counts. Do not run it against a non-disposable database for testing.

## Phase 4 — company settings and members

Plan: store company settings in Neon under forced RLS, cache through the tenant-scoped KV key and clear it after updates; register company/member tools with current-role checks; create invitations without sending email; require a signed-in verified matching email to accept in the browser; and let users select an active company before reconnecting.

**Gate: PENDING-DB.** Typecheck and the DB-independent unit/schema/role/cache/email tests passed. The database-backed admin success/403 cases, RLS row behavior, invitation adapter writes, and next-request membership revocation await a safe `_test` database. No production database or Hyperdrive was contacted.

Commands and actual output:

```text
$ npm run typecheck
> learn-mcp-step-07@0.1.0 typecheck
> cf workers types && tsc
{
  "path": ".cloudflare/types/index.d.ts"
}
EXIT_CODE=0

$ npm test
> learn-mcp-step-07@0.1.0 test
> vitest run && node scripts/run-node-tests.mjs

 RUN  v4.1.12 .../step-07-multi-tenancy

 Test Files  4 passed | 1 skipped (5)
      Tests  13 passed | 1 skipped (14)
   Duration  716ms

Skipped 4 Postgres-dependent Node test files: TEST_DATABASE_URL is missing or its database name does not end in _test.
EXIT_CODE=0
```

### Phase 4 manual checklist

1. Create the dedicated disposable `_test` database and set its URL in ignored `.dev.vars` to enable the live membership/settings/invitation tests.
2. Create a Step 07 Workers KV namespace and put its ID in the `SETTINGS_KV` binding in `cloudflare.config.ts`.
3. Create a Step 07 D1 database and apply both Better Auth and tenant-route migrations before deploying.
4. Create/confirm the shared and enterprise Hyperdrive configs and local `ENTERPRISE_DATABASE_URL` after the enterprise Neon database exists.
5. To exercise invitations, use two signed-in accounts with verified email addresses; the server does not send invitations.

## Phase 6 — cross-tenant test suite

`remove_member` now has a strict, email-only input schema. The wire tests check the published schema and verify that removal by email revokes the member's existing token on its next request. The repo ignores `.cloudflare/` at the root.

The first database-backed run exposed stale tool inventories and a migration-count assertion, a source-file check that workerd could not read, and a resource and prompt assertion that expected empty lists. The Worker returns JSON-RPC `-32601` for both unregistered methods. The run also exposed an invitation link ID mismatch. Better Auth assigns the ID on creation, so the server now uses the ID returned by its adapter.

The ignored Step 07 configuration still named `neondb`. A process-only override targeted `step07_test` on the configured Neon endpoint.

```text
error: database "step07_test" does not exist
EXIT_CODE=1
```

The PostgreSQL error code was `3D000`. The run stopped during setup. Verification continued against a disposable local PostgreSQL 18 database named `step07_test` with a pre-created `stockroom_connector` role. Both simulated Hyperdrive bindings used that database. The hosted checks below supersede the earlier pending status: `step07_test` and `step07_enterprise` now both have all eight business migrations.

### Earlier local verification output

```text
$ npm run typecheck
> cf workers types && tsc
{
  "path": ".cloudflare/types/index.d.ts"
}
EXIT_CODE=0

$ npm test
test database ready: step07_test
 Test Files  14 passed (14)
      Tests  112 passed (112)
ℹ tests 82
ℹ pass 82
ℹ fail 0
ℹ skipped 0
EXIT_CODE=0
```

### Earlier planted-bug proof (local scratch run)

In a scratch copy, removing the tenant predicate from `list_orders` still passed the tenancy suite with RLS active. Appending a synthetic enterprise row to the shared query result then made the no-`WHERE` isolation assertion fail. Both files were restored and compared with the working copies before the final run.

```text
Phase 6 proof stage: no-tenant-predicate
      Tests  4 passed (4)
EXIT_CODE=0

Phase 6 proof stage: planted-foreign-row
AssertionError: expected false to be true // Object.is equality
      Tests  1 failed | 3 passed (4)
EXIT_CODE=1

Phase 6 proof stage: restored
      Tests  4 passed (4)
EXIT_CODE=0
Scratch changes reverted and restored proof passed
```

### Hosted Neon verification — 2026-12-15

The configured `TEST_DATABASE_URL` targets `step07_test`; `ENTERPRISE_DATABASE_URL` targets `step07_enterprise`. No connection strings or passwords were printed. `npm run db:migrate:all` takes the shared target from `DATABASE_URL`, so for this run only the process environment mapped `DATABASE_URL` to `TEST_DATABASE_URL`; the checked-in script still read `ENTERPRISE_DATABASE_URL` normally.

```text
$ npm run typecheck
> learn-mcp-step-07@0.1.0 typecheck
> cf workers types && tsc
{
  "path": ".cloudflare/types/index.d.ts"
}
EXIT_CODE=0

$ npm test
test database ready: step07_test
 Test Files  14 passed (14)
      Tests  112 passed (112)
ℹ tests 82
ℹ pass 82
ℹ fail 0
ℹ skipped 0
EXIT_CODE=0

$ npm run db:migrate:all (DATABASE_URL mapped to TEST_DATABASE_URL for this process)
database target: HYPERDRIVE (step07_test)
  done: 0 applied, 8 already applied
database target: ENTERPRISE_HYPERDRIVE (step07_enterprise)
  applied 0001_staging_flat_sales.sql
  applied 0002_1nf_order_lines.sql
  applied 0003_2nf_customers_products.sql
  applied 0004_3nf_companies_sales.sql
  applied 0005_demo_company_seed.sql
  applied 0006_row_level_security.sql
  applied 0007_connector_grants.sql
  applied 0008_company_settings.sql
  done: 8 applied, 0 already applied
EXIT_CODE=0

Migration ledger comparison:
step07_test: 8 migrations; latest 0008_company_settings.sql
step07_enterprise: 8 migrations; latest 0008_company_settings.sql
filename and SHA-256 migration records identical: true
```

The latest Phase 6 gate used a scratch source copy and the disposable Neon test database. With `list_orders`' tenant predicate made always true, RLS still held for both tenant views (shared and dedicated); the cross-tenant file reported `Tests 4 passed (4)`. Injecting a synthetic foreign row into the shared view failed at its company-ownership assertion (`Tests 1 failed | 3 passed (4)`, exit 1). Injecting a synthetic shared row into the dedicated view failed at its corresponding assertion with the same counts and exit code. After restoring the scratch source and test files byte-for-byte from the working tree, the clean cross-tenant file reported `Tests 4 passed (4)`, exit 0. In this test harness both simulated Hyperdrive bindings point to `step07_test`; the separate enterprise Neon database was checked for matching migrations, not used by Vitest.
