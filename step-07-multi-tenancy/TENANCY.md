# Tenancy decision and request context

## Request context

The server verifies the bearer token before building an MCP server. The token's `sub` identifies the user and its `org_id` identifies the one company selected when the user connected. The tenant resolver looks up that exact `(userId, organizationId)` membership on every request and takes the current role from the membership row. A missing row refuses the request; a role change takes effect immediately. A token for one company cannot be switched by a tool argument. Until the tenant router is built, all resolved contexts use the `shared` tier.

The resolved context is `{ orgId, userId, role, tier, requestId }`. The request factory passes that same context to every registered handler. `tenantKey(ctx, ...parts)` creates `org:<orgId>:...` KV names; `tenantObjectName(ctx)` creates `org:<orgId>:user:<userId>` names; and `tenantEnvelope(ctx)` supplies `{ orgId, userId, requestId }` for later queues, Workflows, tasks and events. These values come only from the verified request context.

## Isolation decision and routing

Stockroom uses shared Neon tables with row-level security for the standard tier. Enterprise tenants get a dedicated Neon database when their contract or compliance needs justify the added cost and migration work. Schema-per-tenant is not the default: it adds schema management and migration fan-out without the operational separation of a dedicated database. The shared database remains isolated by transaction-local `app.tenant_id`; the enterprise route uses its own Hyperdrive binding and the same numbered business migrations.

| Model | Isolation | Cost | Migrations | Noisy neighbours | Backups | Compliance |
| --- | --- | --- | --- | --- | --- | --- |
| Shared schema with RLS | Strong row boundary when every table forces RLS and the connector role cannot bypass it; one policy error can expose many tenants | Lowest; shared compute and storage | One migration set per shared database | Highest contention between tenants | Whole database restore; tenant-only restore needs a logical export | Can meet many controls with careful evidence, but does not provide a separate database boundary |
| Schema per tenant | Separate namespaces, but shared roles and database still require careful grants and search paths | Moderate; one database, more objects | Apply each migration to every schema and track partial failures | Still shares CPU, memory, connections and storage | Schema export/restore is possible but operationally involved | Better namespace separation; shared infrastructure may not meet isolation requirements |
| Database or Neon project per tenant | Strong database boundary; separate projects can also separate operational ownership | Highest; separate compute/storage and connection config | Fan out and verify the same migration version across databases | Lowest cross-tenant contention when resources are separately sized | Per-database restore and retention controls | Easiest to demonstrate dedicated data boundaries, but compliance still depends on the full deployment and operating process |

Decision: small and standard-plan companies use shared schema with forced RLS. Enterprise companies with contractual isolation, restore, or compliance requirements use a dedicated Neon database and Hyperdrive binding. A separate Neon project is reserved for requirements that also need independent operational ownership.

The D1 `tenants` table stores `org_id`, `tier`, and the allowed database binding name. A new company receives `shared`/`HYPERDRIVE`. The request router validates that pair, chooses `HYPERDRIVE` or `ENTERPRISE_HYPERDRIVE`, and creates the per-request `RequestDatabase`. Sales tools receive only `RequestDatabase` and the verified caller; they do not branch on tier. `npm run db:migrate:all` applies the same `db/migrations/` files to the shared and configured enterprise database URLs and reports each database name and migration result without logging its URL.

## Company-data inventory

| Surface | Current data access | Tenant handling |
| --- | --- | --- |
| Tools | `describe_schema`, `answer_business_question`, `compare_designs`, `list_orders`, `get_sales_summary`, `create_order`, `list_company_members` | Sales tools receive the request database and context-bound caller; `forTenant(orgId, ...)` sets transaction-local RLS. Member listing checks the current role and uses the context's company. No tool takes a company or user ID. |
| Resources | None registered | Any future caller-dependent resource must use the same request context and private cache scope. |
| Prompts | None registered | Any future company-specific prompt must use the same request context; identifiers are not arguments. |
| KV | No company data stored yet | Future keys use `tenantKey(ctx, ...)`, starting with `org:<orgId>:`. |
| Logs | Database connection errors and close failures | Log only error codes or sanitized messages; never log tokens, connection strings, or business rows. Add `orgId` and `requestId` through approved tenant helpers when structured audit logs are introduced. |

Step 07 also registers `list_my_companies`, `get_company_settings`, `update_company_settings`, `invite_member`, and `remove_member`. The company list tells the user to choose a company in `/companies` and reconnect; the MCP token itself remains unchanged. Company settings are stored in `public.company_settings` under forced RLS and cached only at `tenantKey(ctx, "settings")`; a successful update clears that company's cache key. Membership writes go through Better Auth's D1 adapter and the verified request context. Invitation creation sends no email. A signed-in browser accepts at `/invitation/accept`; the Worker checks that the session is verified and the email matches the pending invitation before calling Better Auth's accept endpoint. A member cannot change settings, invite, or remove.

## Verification cases

- Removed member token: refused before the MCP handler runs.
- Demoted administrator token: the next call reads the new membership role and refuses the admin tool.
- Forged company argument: rejected by the tool input schema or ignored; it cannot change the token-bound company.
- Helper tests cover the KV key, Durable Object name, and background envelope formats.
- Router unit tests cover shared and enterprise binding selection and the default shared mapping. Live Neon route checks and migration-version comparison remain pending until the two isolated databases and Hyperdrive bindings are provisioned.
- Non-database tests cover settings cache key/invalidation and company separation, admin/member role checks, multi-company token selection from the active signed-in session, verified-email invitation matching, tool input schemas, and annotations. Database-backed tool tests remain pending the disposable `_test` database.

## Cross-tenant verification status

`test/tenancy/unit.test.ts` verifies active-company selection, allow-listed database bindings, and tenant-scoped keys. `test/tenancy/cross-tenant.integration.test.ts` exercises shared-to-enterprise and enterprise-to-shared order reads with forged company/user/order identifiers, a query without an application `WHERE` (RLS must still scope it), empty resources/prompts, and a guessed resource URI. The integration suite was not run because the configured `TEST_DATABASE_URL` names `neondb`, not a disposable `_test` database. Therefore the live bidirectional isolation and planted-bug proof are pending; this record does not claim they passed.
