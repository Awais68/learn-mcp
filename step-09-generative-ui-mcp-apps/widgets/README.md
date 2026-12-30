# Local Phase 02+03 MVP

OrdersTable, SalesChart and OrderForm are independent React/strict TypeScript entries. Each Vite + vite-plugin-singlefile build emits one HTML file with inlined JS/CSS; the Worker imports generated TypeScript strings. No external assets, network calls, storage, identity or tokens are used by the widgets. Initial views wait for authenticated tool data. React escapes data; an error boundary, loading/error/empty states, semantic tables, native form controls, visible focus, host light/dark themes and safe-area insets are included.

`npm run build:widgets` creates the artifacts. `npm run check:widgets` rejects missing, stale, altered, oversized or externally dependent artifacts. Wrangler's `build.command` runs this check even when invoked directly. `npm run build` performs a local Worker dry run; it never deploys. `npm run verify:widgets` compares two clean builds byte for byte. npm dev/deploy/typecheck hooks rebuild first.

Per-widget limits are **500,000 raw bytes / 145,000 gzip bytes**, enforced in `scripts/widget-artifacts.mjs`. Complete data result envelopes are limited to **32,768 UTF-8 bytes**. Orders and sales have at most 50 rows; catalog lookup pages have at most 25. Oversized results fail clearly rather than silently discarding rows. SalesChart preserves `truncated` and accepts only month/product/customer groupings. No weekly data is inferred.

## Installed API authority

Verified directly in `@modelcontextprotocol/ext-apps@2.2.0`:

- `dist/src/constants.d.ts`: `RESOURCE_MIME_TYPE = "text/html;profile=mcp-app"`.
- `dist/src/server/index.d.ts`: preferred tool metadata is `_meta.ui.resourceUri`; `ui/resourceUri` is the deprecated alias and is not used by our registrations.
- `dist/src/spec.types.d.ts`: resource metadata is `_meta.ui`, with `csp`, `permissions`, `prefersBorder`, `availableDisplayModes`.

Resources: `ui://stockroom/orders-v1.html`, `ui://stockroom/sales-v1.html`, `ui://stockroom/order-form-v1.html`. They contain static templates and no tenant data; `/mcp` authenticates resource requests. All CSP domain arrays are empty, permissions are empty, display mode is inline. The host supplies sandbox enforcement; live host enforcement is not verified locally.

`App` handlers are installed before `connect`. Data arrives through `ontoolresult`; lookups and submissions use `callServerTool`. Host theme updates use `onhostcontextchanged`. No client-specific API is used.

## Tools and order safety

`list_orders` and `get_sales_summary` retain their structured outputs and useful text, with widget metadata added. `open_order_form` is read-only and explains the text-only flow. `lookup_customers` and `lookup_products` support bounded name search and keyset pagination. Each HTTP callback re-resolves verified claims against current D1 membership; each sales tool checks the resulting role and scopes SQL through `forTenant`.

The MVP form creates one line per submission (the tool supports up to 50), asks the user to confirm current catalog pricing, then freezes arguments and its UUID idempotency key for retries. Unknown outcomes cannot be edited into a different retry. A successful receipt enables a new order. Explicit validation failures can be corrected through a new form in the conversation. Money estimates use bigint cents; the server uses PostgreSQL numeric arithmetic and returns exact decimal strings. Catalog ambiguity is an explicit error, never an arbitrary first match.

`db/migrations/0012_order_submissions.sql` is source only, not applied. It stores retry claims and receipts under forced tenant RLS. Claim, order and receipt commit in one transaction. PostgreSQL uniqueness serializes concurrent retries. References use a full random UUID. SQL behavior/concurrency/RLS remain not verified until a guarded disposable local database is configured.

## Verification

`TEST_DATABASE_URL='' npm test` runs the baseline, two database-free Node files and widget/MVP tests. An explicit empty environment value prevents loading a private test URL. Any nonempty test URL must target a loopback host and exactly `step-09-test`, without connection overrides, and differ from the development target. Remote branches and other names fail before client creation. The inherited migration-runner integration test, which creates additional databases, is excluded from this MVP runner. Retrieval evals remain a separate explicit command.

Real Claude/ChatGPT rendering, accessibility inspection, OAuth/D1 integration, database concurrency and cross-tenant SQL are **not verified** by the local mocks. No provisioning, migration, deployment or commit was performed.
