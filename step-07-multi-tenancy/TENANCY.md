# Tenancy decision and request context

## Request context

The server verifies the bearer token before building an MCP server. The token's `sub` identifies the user and its `org_id` identifies the one company selected when the user connected. The tenant resolver looks up that exact `(userId, organizationId)` membership on every request and takes the current role from the membership row. A missing row refuses the request, and a role change takes effect on the next request. The tenant router then resolves the company’s tier and database binding.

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
| KV | Cached company settings | The cache key comes from `tenantKey(ctx, "settings")`, starting with `org:<orgId>:`. |
| Logs | Database connection errors and close failures | Log only error codes or sanitized messages; never log tokens, connection strings, or business rows. Add `orgId` and `requestId` through approved tenant helpers when structured audit logs are introduced. |

Step 07 also registers `list_my_companies`, `get_company_settings`, `update_company_settings`, `invite_member`, and `remove_member`. The company list directs the user to choose a company in `/companies` and reconnect. Company settings are stored in `public.company_settings` under forced RLS. A successful update clears that company's cache key. Membership writes go through Better Auth's D1 adapter. The invitation link uses the ID returned by the adapter. A signed-in browser accepts at `/invitation/accept` after the Worker verifies that the signed-in email matches the pending invitation. Owners and admins can change settings and manage memberships.

`remove_member` accepts one field, the member's email. The server normalizes the email, resolves it to a user internally, and looks up and removes the membership within the caller's verified company. The existing `userId` field in `list_company_members` is output metadata. The removal schema rejects extra fields, and the company comes from the verified token.

## Verification cases

- Removed member token: refused before the MCP handler runs.
- Demoted administrator token: the next call reads the new membership role and refuses the admin tool.
- Forged company argument: rejected by the tool input schema or ignored; it cannot change the token-bound company.
- Helper tests cover the KV key, Durable Object name, and background envelope formats.
- Router unit tests cover shared and enterprise binding selection and the default shared mapping. The live migration runner connected to `step07_test` and `step07_enterprise`; each has migrations `0001` through `0008`, and their recorded filenames and SHA-256 checksums match.
- The tests cover settings cache isolation and invalidation, current role checks, active-company selection, verified-email invitation matching, tool input schemas, and annotations. The database-backed company tools test removes a member by email and checks that the member’s existing token is refused on its next request.

## Cross-tenant verification status

`test/tenancy/unit.test.ts` verifies active-company selection, allow-listed database bindings, and tenant-scoped keys. `test/tenancy/cross-tenant.integration.test.ts` exercises shared-to-enterprise and enterprise-to-shared order reads with forged company, user, and order identifiers. It also checks a query without an application `WHERE`, rejection of unregistered resource and prompt methods, and a guessed resource URI.

The latest `npm run typecheck` exited 0. `npm test` against the configured Neon `step07_test` reported `Test Files  14 passed (14)`, `Tests  112 passed (112)`, `ℹ pass 82`, and `ℹ fail 0`. The test harness deliberately maps both simulated Hyperdrive bindings to `step07_test`; it does not exercise queries on the separate enterprise database. The migration command separately connected to both Neon databases and confirmed identical migration ledgers through `0008_company_settings.sql`.

The latest Phase 6 proof used a scratch copy. Making the `list_orders` tenant predicate always true still passed all four tests under RLS for both tenant views. Injecting a synthetic enterprise row into the shared view and, separately, a synthetic shared row into the enterprise view each triggered the expected ownership assertion (`Tests  1 failed | 3 passed (4)`, exit 1). Restoring the source and test files byte-for-byte and rerunning produced `Tests  4 passed (4)`, exit 0. Both simulated bindings in this proof targeted `step07_test`, as configured by Vitest; the independent enterprise database was confirmed at the same migration version. [Phase 6 command output](PROGRESS.md#planted-bug-proof)
