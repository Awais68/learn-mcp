# Step 07 work log

Updated 2026-12-14. No commits, pushes, deploys, or Cloudflare secret commands have been run.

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

1. Set `TEST_DATABASE_URL` locally in ignored `.dev.vars` to a disposable Postgres database whose database name ends in `_test`. Do not paste the URL into chat. The current URL is deliberately rejected by the safety guard.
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
5. Set `TEST_DATABASE_URL` in ignored `.dev.vars` to a separate disposable database whose name ends in `_test`; the current value is rejected before any connection.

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

Plan: place shared↔enterprise boundary tests under `test/tenancy/`, check forged IDs, order identifiers, a query with no application `WHERE`, guessed resource URIs, resource/prompt inventory, and retain the existing removal tests. Both Hyperdrive test bindings point only at the configured disposable `_test` database for simulation. No other `.dev.vars` connection string is used for tests.

**Gate: PENDING-DB.** Typecheck passed. The five DB-independent test files passed (16 assertions/tests); one explicit database-required test is skipped, and the Node Postgres suite reports four files skipped. The integration suite and the scratch planted-bug proof remain pending because the configured test database name is `neondb`; the safety check refused it before connecting. The database name itself is not a safe disposable `_test` target.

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

 Test Files  5 passed | 1 skipped (6)
      Tests  16 passed | 1 skipped (17)
   Duration  748ms

Skipped 4 Postgres-dependent Node test files: TEST_DATABASE_URL is missing or its database name does not end in _test.
EXIT_CODE=0
```

### Phase 6 manual checklist

1. Set `TEST_DATABASE_URL` in ignored `.dev.vars` to a separate disposable database whose name ends in `_test`; the current `neondb` target is intentionally refused before connection.
2. Create a real dedicated enterprise Neon database and its Hyperdrive binding; the integration simulation uses the same disposable test DB for both bindings and is not proof of production separation.
3. With the safe test DB configured, run `npm test` to exercise both directions and the RLS query without `WHERE`.
4. In a scratch copy only, remove a tool `WHERE` and simulate an RLS bypass; run the tenancy suite to show the planted leak fails, revert the scratch change, and record both outputs. This was not attempted without the safe test database.
