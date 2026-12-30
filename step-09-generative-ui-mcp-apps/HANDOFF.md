# Step 09 Phase 01 remediation evidence

## step-09-test connector reset result — 2026-12-28

**Latest outcome: PASS.** Executed the exact approved reset command once for `stockroom_connector` on `step-09-test` only. This result supersedes the historical pending-confirmation statements below.

| Branch | Branch ID | Endpoint ID |
| --- | --- | --- |
| step-09-test | `br-royal-moon-begxvxn5` | `ep-still-glade-beuao7c9` |
| step-09 | `br-small-mountain-bedoel7o` | `ep-curly-moon-betyr665` |
| Deployed Step 08 | `br-winter-darkness-bei2iv97` | `ep-bitter-cloud-be42j3jh` |

Project: `summer-wind-79958403`.

| Verification | Result |
| --- | --- |
| Branch/endpoint mappings and original-credential login prechecks | PASS |
| step-09-test reset succeeded and password changed | PASS |
| step-09-test new credential works on `step07_shared` | PASS |
| step-09-test new credential works on `step07_enterprise` | PASS |
| Step 08 credential unchanged and still works on shared and enterprise | PASS |
| step-09 credential unchanged and still works on shared and enterprise | PASS |
| step-09-test credential differs from Step 08 | PASS |
| step-09-test credential differs from step-09 | PASS |

Credentials were compared only in memory; none were displayed or saved. Authentication checks used fresh read-only SQL connections. `learn_mcp_step09_test` was not created; no application tests or migrations ran. Stopped after recording this result.

---

## step-09 connector password reset verified — 2026-12-28

**Previous outcome:** After the user's explicit approval of confirmation 1, reset only `stockroom_connector` on `step-09` (`br-small-mountain-bedoel7o`). The command succeeded once; all authentication and isolation checks passed. The `step-09-test` password remains unchanged and its reset requires separate confirmation. This section supersedes earlier pending-first-reset statements.

Executed exactly:

```bash
neon roles reset-password stockroom_connector --project-id summer-wind-79958403 --branch br-small-mountain-bedoel7o --wait --output json > /dev/null
```

Before the reset, verified branch-to-endpoint mappings and fresh `stockroom_connector` logins to `step07_shared` on all three branches. Credentials were retrieved and compared only in memory; reset stdout was discarded. No credential or connection string was printed or saved.

| Check after reset | Result |
| --- | --- |
| step-09 password changed | Passed |
| step-09 new credential authenticates to shared and enterprise databases | Passed |
| Deployed Step 08 original credential still authenticates to both databases | Passed |
| Deployed Step 08 password unchanged | Passed |
| step-09-test original credential still authenticates to both databases | Passed |
| step-09-test password unchanged | Passed |

Branches checked: Step 08 `br-winter-darkness-bei2iv97` / `ep-bitter-cloud-be42j3jh`; step-09 `br-small-mountain-bedoel7o` / `ep-curly-moon-betyr665`; step-09-test `br-royal-moon-begxvxn5` / `ep-still-glade-beuao7c9`. Each SQL check used a fresh connection with `default_transaction_read_only=on`, `BEGIN READ ONLY`, a SELECT of current user/database/read-only status, and `ROLLBACK`. No application tests, migrations, schema/data changes, database deletions, deployment, local/Worker secret updates, commit or push ran. Only this handoff was edited in the repository.

**Confirmation 2 — pending; proposed command, not executed:**

```bash
neon roles reset-password stockroom_connector --project-id summer-wind-79958403 --branch br-royal-moon-begxvxn5 --wait --output json > /dev/null
```

If separately approved, verify mappings and current authentication first, reset only the test-branch connector, then verify its new login and unchanged original credentials on deployed Step 08 and step-09. Stop on any mismatch. The user retrieves and enters credentials privately. Test-database creation, guard implementation and test execution remain unperformed and outside this approval.

Stopped for explicit confirmation 2.

---

## step-09-test created and read-only follow-up — 2026-12-28

**Previous outcome:** Created `step-09-test` with the exact confirmed command below. Verified **9/10 branches** (fresh branch list, organization plan `free`, and current [Neon plan limits](https://neon.com/docs/introduction/plans)). No password resets, database creation/deletion, migrations, application tests, deployments, commits or pushes ran. Only this handoff was edited in the repository. This section supersedes historical pending-creation statements below.

```bash
neon branches create --project-id summer-wind-79958403 --name step-09-test --parent br-small-mountain-bedoel7o --type read_write --no-secrets --output json
```

The sandbox attempt could not reach the API; the identical command succeeded with elevated network access. Creation time: `2026-12-28T17:56:35Z`.

| Field | Verified value |
| --- | --- |
| Project | `summer-wind-79958403` |
| Branch | `br-royal-moon-begxvxn5` (`step-09-test`) |
| Parent | `br-small-mountain-bedoel7o` (`step-09`) |
| Endpoint | `ep-still-glade-beuao7c9` |
| Direct host | `ep-still-glade-beuao7c9.c-9.us-east-2.aws.neon.tech` |
| Parent endpoint | `ep-curly-moon-betyr665` |

Read-only SQL on the child's `step07_shared` and `step07_enterprise` confirmed all eleven migration entries through `0011_policy_documents.sql`, vector `0.8.7`, and enabled/forced RLS on `policy_documents` and `policy_passages`. Connections enforced `default_transaction_read_only=on`, used `BEGIN READ ONLY`, and ended with `ROLLBACK`. Credentials stayed in memory and were not printed.

The same parent schema queries matched the saved pre-creation results exactly. Parent branch identity/configuration fields matched the saved branch metadata, except `updated_at` advanced and `logical_size` populated from null to 97,615,872 bytes. The parent endpoint retained its ID, host and configuration; its last update before the parent SQL recheck was `17:51:46Z`, before child creation. No parent operation appeared since child creation in the latest 1,000 project operations. The subsequent read-only parent connection may wake its compute. This verifies the checked schema/configuration, not byte-for-byte business-data equality or literally identical runtime metadata. No writes or resets were issued against the parent.

### Test database target and proposed guard (read-only review)

Currently `.env.test` is absent and `TEST_DATABASE_URL` is unset in the inspected process. Consequently no DB-dependent target is currently selected. `.env.test.example` proposes **`learn_mcp_step09_test`**; `.dev.vars.example` still has the generic `learn_mcp_test` placeholder. The target database must be selected explicitly rather than inferred from the branch name. `loadEnvFile` preserves an already-set shell variable, so the shell can override the file.

The child currently inherits only `neondb`, `neondb_test`, `step07_shared`, `step07_enterprise`, `step07_test`, and `step08_test`. **`learn_mcp_step09_test` does not exist yet.** Creating that database is a separate, unperformed change. Do not repurpose a leftover database or run tests now.

Proposed future value (credentials entered privately by the user):

```dotenv
TEST_DATABASE_URL=postgresql://USER:PASSWORD@ep-still-glade-beuao7c9.c-9.us-east-2.aws.neon.tech:5432/learn_mcp_step09_test?sslmode=require
```

Use a role with the DDL rights required by global setup; resetting `stockroom_connector` does not grant those rights. The existing suffix check and raw equality comparison with `DATABASE_URL` do **not** enforce branch isolation. Proposed guard below must run on the exact effective URL before constructing `pg.Client`; it is documented here, **not implemented**. It rejects other hosts/databases and query-parameter routing overrides. Keep the URL out of error messages.

```ts
const target = new URL(url); // url = databaseUrl("TEST_DATABASE_URL")
if (
  !["postgres:", "postgresql:"].includes(target.protocol) ||
  target.hostname !== "ep-still-glade-beuao7c9.c-9.us-east-2.aws.neon.tech" ||
  (target.port !== "" && target.port !== "5432") ||
  target.pathname !== "/learn_mcp_step09_test" ||
  target.search !== "?sslmode=require" ||
  target.hash !== "" ||
  target.username === "" || target.password === ""
) {
  throw new Error("Refusing reset: expected the designated database on step-09-test.");
}
```

After `client.connect()` and before any `RESET ROLE` or DDL, add a server-side database identity check:

```ts
const identity = await client.query<{ database: string }>(
  "SELECT current_database() AS database",
);
if (identity.rows[0]?.database !== "learn_mcp_step09_test") {
  throw new Error("Refusing reset: connected database does not match the test target.");
}
```

The guard belongs in the connection path, not just an optional wrapper. Apply the shared target validation to Vitest configuration and the Node test entry points too: `npm run test:scripts` can bypass global setup. `test/node/migrate.test.ts` deliberately connects to `/postgres` on the same host, then creates/drops `learn_mcp_migrate_test_<pid>`; those separate test connections need a narrowly scoped policy on this same test host. The main global-setup reset stays limited to `learn_mcp_step09_test`. No test code was edited or executed.

### Leftover databases and Hyperdrive references

A recursive exact-name scan of Step 09 non-Markdown files (including hidden config files; excluding dependencies, generated build/cache directories and lockfile) found **zero references** to `neondb`, `neondb_test`, `step07_test`, or `step08_test`. `neondb_owner` in a comment is a role name, not a reference to the database `neondb`; historical Markdown mentions are evidence, not routing configuration.

Step 09's canonical Wrangler configuration still has placeholder Hyperdrive IDs and localhost placeholder databases; the config adapter derives its bindings from that file. A fresh read-only Cloudflare Hyperdrive inventory found no Step 09-named entry and neither configured placeholder ID. Thus no configured Step 09 Hyperdrive routes to these inherited databases. The name inventory alone is not a claim that every unrelated account resource is unused. All four leftovers remain untouched.

### Password-reset plan — neither command executed

Only `stockroom_connector`, first on `step-09`, then on `step-09-test`, with separate confirmations. Installed `neon roles reset-password --help` verified the positional role, `--project-id`, `--branch`, and `--wait`; global help verified `--output json`. Reset output contains the new password, so discard stdout rather than exposing it in the transcript. The user retrieves and enters credentials privately; no local or Worker secret updates are included in these reset approvals. [Neon roles documentation](https://neon.com/docs/manage/roles) confirms roles belong to individual branches.

Before each reset, verify the endpoint/branch mapping and fresh login with the existing Step 08 connector credential; keep credential values in memory. After each reset, verify target login with its new credential and unchanged Step 08 login with its original credential; verify the other Step 09 branch still accepts its original credential. Report only booleans and nonsecret IDs. Stop on an isolation or authentication mismatch.

**Confirmation 1 — pending; reset step-09 only:**

```bash
neon roles reset-password stockroom_connector --project-id summer-wind-79958403 --branch br-small-mountain-bedoel7o --wait --output json > /dev/null
```

**Confirmation 2 — request separately after the first reset and checks pass; reset step-09-test only:**

```bash
neon roles reset-password stockroom_connector --project-id summer-wind-79958403 --branch br-royal-moon-begxvxn5 --wait --output json > /dev/null
```

Stopped for confirmation 1. Approval of that command does not approve confirmation 2, test database creation, guard implementation, tests or deployment.

---

**Previous outcome (2026-12-28):** Created only `step-09` using the exact revised command confirmed by the user. The project now has **8 branches**. Read-only checks passed on the new branch's shared and enterprise databases. The parent endpoint metadata is unchanged and no new parent operations appeared. No password reset, `step-09-test`, migration, deployment or other resource mutation was performed. **Stopped pending the user's confirmation of the next create.** Historical pending/rejected statements below describe earlier attempts and are superseded by this result.

## Confirmed step-09 creation and verification — 2026-12-28

Pre-check: ran `neon branches create --help`. It supports `--project-id`, `--name`, `--parent`, `--type read_write`, and explicitly documents `--no-secrets`. The referenced global `neon --help` confirms `--output json`. Every flag exists; no flag was changed. Executed once, successfully:

```bash
neon branches create --project-id summer-wind-79958403 --name step-09 --parent br-winter-darkness-bei2iv97 --type read_write --no-secrets --output json
```

The complete CLI JSON was shown in the session with credentials omitted by `--no-secrets`. Relevant creation-result fields (excerpt):

```json
{
  "branch": {
    "id": "br-small-mountain-bedoel7o",
    "project_id": "summer-wind-79958403",
    "parent_id": "br-winter-darkness-bei2iv97",
    "parent_lsn": "0/3A892200",
    "name": "step-09",
    "pg_version": 18,
    "init_source": "parent-data",
    "created_at": "2026-12-28T17:46:04Z"
  },
  "endpoints": [
    {
      "id": "ep-curly-moon-betyr665",
      "branch_id": "br-small-mountain-bedoel7o",
      "type": "read_write",
      "suspend_timeout_seconds": 0
    }
  ]
}
```

Inherited databases, verified through the new branch's database-list API: `neondb`, `neondb_test`, `step07_enterprise`, `step07_shared`, `step07_test`, `step08_test`. No databases were separately created or removed.

Read-only SQL ran only against the new endpoint `ep-curly-moon-betyr665`, separately in `step07_shared` and `step07_enterprise`. Each connection enforced `default_transaction_read_only=on`, used `BEGIN READ ONLY`, and ended with `ROLLBACK`. Endpoint host and database identity were checked before connecting; credentials stayed in memory and connection strings were not printed. Both databases returned:

- Migration ledger: all 11 entries, `0001` through `0011_policy_documents.sql`.
- pgvector: `0.8.7`.
- `public.policy_documents`: RLS enabled and forced.
- `public.policy_passages`: RLS enabled and forced.

These schema checks apply to the shared and enterprise databases, not every inherited historical database. No application tests or migrations ran.

Before/after metadata comparison (latest 1,000 project operations queried in each snapshot; 103 parent operations in each):

```json
{
  "branch_count": 8,
  "new_branch_ids": [
    "br-small-mountain-bedoel7o"
  ],
  "parent_endpoints_unchanged": true,
  "new_parent_operations": [],
  "parent_operation_ids_unchanged": true,
  "step09_test_exists": false
}
```

Parent `br-winter-darkness-bei2iv97` retained endpoint `ep-bitter-cloud-be42j3jh`, with identical endpoint metadata and parent operation ID sets. No SQL was run on the parent. Initial metadata access encountered the sandbox's read-only CLI refresh-lock restriction; the authorized command succeeded with elevated filesystem/network access.

Next create is **not executed** and requires separate user confirmation:

```bash
neon branches create --project-id summer-wind-79958403 --name step-09-test --parent br-small-mountain-bedoel7o --type read_write --no-secrets --output json
```

Passwords, other resources and deployments remain untouched. This update changes only `HANDOFF.md` in the repository; no commit or push was made.

## Historical record

**Latest outcome (2026-12-27):** The user authorized only the exact first `step-09` create command after checking installed CLI flags. All flags passed the help check, but Neon rejected the command with exit 1: `ERROR: modifying the suspend interval is not permitted on this account`. No branch was created. A fresh read-only comparison confirms seven branches, unchanged branch IDs, no `step-09` or `step-09-test`, the same parent endpoint and no new parent operations. No retry, password reset or other resource mutation was performed. A revised command requires explicit confirmation.

## First create attempt — rejected by account restriction

Pre-check: `neon branches create --help` lists `--project-id`, `--name`, `--parent`, `--type` with `read_write`, `--suspend-timeout`, and `--secrets` with documented `--no-secrets`. Its referenced `neon --help` lists global `--output` with `json`. No flag was changed.

Exact authorized command executed once:

```bash
neon branches create --project-id summer-wind-79958403 --name step-09 --parent br-winter-darkness-bei2iv97 --type read_write --suspend-timeout 300 --no-secrets --output json
```

The CLI returned no JSON creation result, only the account restriction above. Consequently there are no new branch/endpoint IDs or inherited databases to record, and new-branch migration 0011, pgvector 0.8.7 and forced-RLS checks could not run.

Read-only before/after evidence (Neon metadata GETs; latest 1,000 project operations queried in each successful snapshot):

```json
{
  "branch_count": 7,
  "branch_ids_unchanged": true,
  "step09_branches": [],
  "parent_endpoint_ids": [
    "ep-bitter-cloud-be42j3jh"
  ],
  "parent_endpoints_unchanged": true,
  "new_parent_operations": [],
  "parent_operation_ids_unchanged": true
}
```

Parent: `br-winter-darkness-bei2iv97`. Endpoint metadata and returned parent operation ID sets match before/after. No SQL was run on the parent or any other branch during this attempt. Credentials and connection strings were not printed. Initial read-only inventory attempts encountered network/authentication errors and a slow pagination walk; the successful comparison used bounded CLI-authenticated snapshots.

Proposed revised command, **not executed** (omit the unsupported account-level suspend override and use the account default):

```bash
neon branches create --project-id summer-wind-79958403 --name step-09 --parent br-winter-darkness-bei2iv97 --type read_write --no-secrets --output json
```

Stop for explicit user confirmation of this revised first create. `step-09-test`, password resets, migrations, Worker, D1, KV, Hyperdrive and deployment remain unapproved.

## Approved lineage and pending first create

The source decision supersedes the historical unresolved source gate below. The named Step 08 branch `br-polished-dream-bexoq4hj` is the deployed branch's ancestor, but its shared and enterprise databases only reached migration 0008 in the prior read-only inspection. The deployed branch contains migration 0011, vector 0.8.7 and the forced-RLS policy tables. The user explicitly chose that deployed baseline without renaming, modifying or resetting either existing branch.

Historical first proposal (attempted once and rejected above; do not retry without confirmation):

```bash
neon branches create --project-id summer-wind-79958403 --name step-09 --parent br-winter-darkness-bei2iv97 --type read_write --suspend-timeout 300 --no-secrets --output json
```

Expected: one new full-data branch and its read-write endpoint, inheriting all source databases; branch count 7 → 8. Record returned branch/parent/endpoint IDs and database names, then use read-only catalog verification on `step07_shared` and `step07_enterprise` for migration 0011, vector 0.8.7 and enabled/forced RLS on `policy_documents` and `policy_passages`. Inherited historical databases may have older schemas; do not represent every database as migration 0011. No migration or database-dependent test runs on this branch. Before creating the second branch, show its exact command with the first branch's returned ID and request a separate confirmation.

Password resets: only `stockroom_connector` on each newly created branch, separately confirmed. Neon documents roles as branch-scoped (https://neon.com/docs/security/security-overview). Verify fresh Step 08 authentication with its original credential before and after; compare credentials only in memory and report booleans, never credential strings. Stop if branch isolation cannot be established. User enters all local/Worker credentials manually; never request them in chat. Database-dependent tests are restricted to the verified `step-09-test` endpoint. No tests have run in this phase.

### NOTES-ready lineage text

> Step 09 derives from the deployed Step 08 branch `br-winter-darkness-bei2iv97` (`createdb step08_test`) in Neon project `summer-wind-79958403`, rather than directly from the branch named `step-08-semantic-search-pgvector` (`br-polished-dream-bexoq4hj`). The deployed branch contains the actual shared/enterprise baseline through migration 0011, pgvector 0.8.7 and forced RLS on the policy tables; the named branch was only at migration 0008. This source exception was explicitly approved. Planned lineage: deployed Step 08 → `step-09` → `step-09-test`. Creation and verification are still pending; neither existing Step 08 branch has been modified. Database-dependent tests will target only `step-09-test`.



## Read-only Step 08 source comparison — 2026-12-27

**Outcome: material mismatch; stop for the user's source decision.** The real current **deployed** Step 08 state is `step07_shared` and `step07_enterprise` on `createdb step08_test` (`br-winter-darkness-bei2iv97`). Branching directly from the named Step 08 branch does **not** provide the current Step 08 baseline as-is.

### Identity clarification and verified mapping

There is both a branch named `createdb step08_test` and a database named `step08_test` inside it. The deployed Step 08 Hyperdrives do **not** use the database `step08_test`; they use the two databases below on that branch. The test database was also inspected read-only to resolve the naming ambiguity, and was not altered.

| Role | Branch ID | Endpoint ID | Databases relevant to this decision |
| --- | --- | --- | --- |
| Named Step 08: `step-08-semantic-search-pgvector` | `br-polished-dream-bexoq4hj` | `ep-sweet-surf-be2xidyu` | `step07_shared`, `step07_enterprise` |
| Deployed Step 08: `createdb step08_test` | `br-winter-darkness-bei2iv97` | `ep-bitter-cloud-be42j3jh` | `step07_shared`, `step07_enterprise`; separate `step08_test` database |

The deployed branch's parent ID is `br-polished-dream-bexoq4hj`. GET requests reverified deployed Worker bindings and both Hyperdrive origins:

- `HYPERDRIVE`: `a6361a3789884a148ab0182bdf2bae47` → `ep-bitter-cloud-be42j3jh.c-9.us-east-2.aws.neon.tech` / `step07_shared`.
- `ENTERPRISE_HYPERDRIVE`: `7a1d7531ce1744e18863695bb09cb194` → the same host / `step07_enterprise`.
- Both origins use `stockroom_connector`, port 5432. No configuration was changed.

### Method and limits

Only Neon/Cloudflare metadata GETs and PostgreSQL SELECT queries were used. SQL connections enforced `default_transaction_read_only=on` and explicit `BEGIN READ ONLY`, followed by `ROLLBACK`, with connection and statement timeouts. No migration runner, tests, DDL, DML, ANALYZE, data dump, password reset, branch/endpoint creation or deployment ran. Existing endpoints may wake for reads. Credentials were handled internally and not printed or saved in this report. A first attempt needed network-enabled execution; an initial multiline JSON parsing error was corrected locally before repeating the same read-only inspection.

Catalogs inspected: table names, owners and RLS flags; column metadata; `pg_policies`; role flags and memberships (no password fields); extension versions; and `public.schema_migrations` filenames, checksums and applied timestamps where present. Row magnitudes below come only from `pg_class.reltuples`: they are estimates, may be stale, and `unknown` does not mean zero. No business-row contents or exact business-row counts were retrieved. This is structural evidence, not a claim of data equality or a functional application test.

### Material differences in both shared and enterprise databases

| Check | Named Step 08 branch | Deployed Step 08 branch |
| --- | --- | --- |
| Migration ledger | `0001` through `0008` | `0001` through `0011` |
| Common migration checksums | Match deployed `0001`–`0008` | Match named `0001`–`0008` |
| Step 08 migrations | Missing `0009_semantic_search.sql`, `0010_semantic_search_indexes.sql`, `0011_policy_documents.sql` | All three recorded |
| Extensions | `plpgsql` 1.0; no `vector` | `plpgsql` 1.0 and `vector` 0.8.7 |
| Policy search tables | Absent | `public.policy_documents`, `public.policy_passages` |
| Existing table RLS policies | Match corresponding deployed policies | Same, plus policies for the two new tables |
| RLS on new policy tables | Tables absent | Enabled and forced; `tenant_isolation` is PERMISSIVE, ALL commands, PUBLIC role; both USING and WITH CHECK enforce `org_id = current_setting('app.tenant_id', true)` |
| Roles and memberships | Match deployed catalog | Match named catalog |

`stockroom_connector` can log in and inherits privileges, but is not superuser, cannot create roles/databases, cannot replicate, has no BYPASSRLS and has no direct role memberships. Password equality was not inspected; no resets were performed. Every business table in these databases has enabled and forced RLS; the migration ledger does not. No additional migration/version-named table was found.

### Table list and row-count order of magnitude

Both shared and enterprise databases on the named branch have the following table list. Both deployed databases have the same list plus `public.policy_documents` and `public.policy_passages`. All four retain the staging tables.

| Table | Named shared | Deployed shared | Named enterprise | Deployed enterprise |
| --- | --- | --- | --- | --- |
| `public.categories` | unknown | unknown | unknown | unknown |
| `public.companies` | unknown | unknown | unknown | unknown |
| `public.company_settings` | unknown | unknown | unknown | unknown |
| `public.customers` | unknown | estimated 10^2 | unknown | unknown |
| `public.order_items` | estimated 10^2 | estimated 10^3 | estimated 10^2 | estimated 10^2 |
| `public.orders` | estimated 10^2 | estimated 10^2 | estimated 10^2 | estimated 10^2 |
| `public.policy_documents` | absent | unknown | absent | unknown |
| `public.policy_passages` | absent | unknown | absent | unknown |
| `public.products` | unknown | estimated 10^1 | unknown | unknown |
| `public.schema_migrations` | unknown | unknown | unknown | unknown |
| `staging.customers_2nf` | unknown | unknown | unknown | unknown |
| `staging.flat_sales` | estimated 10^2 | estimated 10^3 | estimated 10^2 | estimated 10^2 |
| `staging.flat_sales_1nf` | estimated 10^2 | estimated 10^2 | estimated 10^2 | estimated 10^2 |
| `staging.order_lines_2nf` | estimated 10^2 | estimated 10^2 | estimated 10^2 | estimated 10^2 |
| `staging.orders_2nf` | estimated 10^2 | estimated 10^2 | estimated 10^2 | estimated 10^2 |
| `staging.products_2nf` | unknown | unknown | unknown | unknown |

### Other databases and the literal `step08_test`

Both branches also contain `neondb`, `neondb_test` and `step07_test`. Their inspected metadata and migration filenames/checksums match across branches. `neondb` has vector 0.8.7 and legacy `documents`/`chunks`, but its ledger ends at `0006`; this does not supply the missing schema in the shared and enterprise databases. `neondb_test` has no user tables. `step07_test` ends at `0008` without vector.

Only the deployed branch contains database `step08_test`. It has the same table names, migrations `0001`–`0011`, vector 0.8.7 and enabled/forced business-table RLS as the deployed shared/enterprise structure. Its catalog row estimates are tens for categories, hundreds for customers/products, thousands for orders/order_items/flat_sales, hundreds for flat_sales_1nf/order_lines_2nf/orders_2nf, and unknown for the remaining tables. It is not either deployed Hyperdrive's origin database. No existing database was altered.

A normal full branch clone also inherits the source's other databases; the approved two-branch shape does not mean only two databases per branch. No database removal is proposed.

### Source options — none selected or executed

1. **Use the deployed Step 08 branch as the direct parent of both new branches.** Source: `br-winter-darkness-bei2iv97`. This preserves the actual deployed schema and data, and retains indirect ancestry from the named Step 08 branch. Trade-off: it differs from interpreting the README as requiring the named branch as the direct parent; it also inherits the source's extra databases. Record an explicit source exception/interpretation without changing the bootcamp README. Existing Step 08 databases and Hyperdrives remain unchanged.
2. **Use the named Step 08 branch as the direct parent, then separately bring only the new branches up to the Step 08 baseline.** Source: `br-polished-dream-bexoq4hj`. This follows the literal named-parent requirement and leaves both existing branches unchanged. Trade-off: the clones are initially behind; applying migrations `0009`–`0011` and rebuilding approved fixtures/embeddings on each new shared and enterprise database requires a separate plan and authorization. Migrations alone do not reproduce the current deployed data; the differing row estimates reinforce that data equivalence must not be assumed. No data-copy operation is authorized by the present read-only scope.

The user requested a stop on material divergence, so no source was selected, no create commands were executed, and the conditional matching-source create proposal was not advanced. After the user chooses a strategy, present the exact commands with that parent ID and obtain explicit confirmation before **each** branch create. Keep exactly `step-09` and `step-09-test`; no upgrade or removal of existing branches.

Any later connector-password plan must reset `stockroom_connector` only on the newly approved branch IDs, separately confirmed. Verify returned branch ID, selected parent ID, endpoint ID and both database names; compare new and existing Step 08 credentials internally and emit only a difference boolean, then verify authentication without exposing credentials. No password reset is currently authorized. Worker, D1, KV, Hyperdrive, secret updates and deployment remain outside this phase.

### Completion and approval boundary

- [x] Two-branch shape recorded; seven existing branches rechecked.
- [x] Both Step 08 source candidates compared structurally, including the literal test database.
- [x] Live Step 08 branch and Hyperdrive mapping reverified.
- [x] Material differences recorded; named branch rejected as an equivalent baseline **as-is**.
- [x] No remote mutation, password reset, business-data dump, commit or push.
- [x] Step 08 Git diff/status empty during this inspection (ignored files are outside this Git check).
- [ ] User selects source strategy; no automatic choice.
- [ ] Exact create commands and subsequent credential/ID verification plan reviewed against the chosen strategy.
- [ ] Separate explicit confirmation before each create; no create authorized yet.

**Stopped for the user's decision.** The older inventory/provisioning proposals below are historical and do not override this decision or authorize additional resources.

## Read-only remote inventory — 2026-12-27 Asia/Karachi

Inventory obtained around 22:44–22:49 UTC on December 26 (December 27 locally). Both CLIs authenticated successfully. The first sandboxed Wrangler request failed on network access; the network-enabled retry succeeded without interactive login. Only metadata GET/list calls were made. Existing authentication was used internally; no credential values were printed or added here. No SQL or database tests ran. This section records resource identifiers and non-secret metadata only.

### Cloudflare account and capacity

Account ID: `41566f0c33e02e38d14eade2ca1f0dc9`.

| Resource | Remote count | Requested addition | Result | Published Free limit | Count fits? |
| --- | ---: | ---: | ---: | ---: | --- |
| D1 databases | 5 | 1 | 6 | 10 | Yes |
| KV namespaces, including preview namespaces | 11 | 1 | 12 | 1,000 | Yes |
| Hyperdrive configurations | 5 | 2 | 7 | 10 | Yes |
| Workers | 9 | 1 | 10 | 100 | Yes |

Sources checked: [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [KV limits](https://developers.cloudflare.com/kv/platform/limits/), [Hyperdrive limits](https://developers.cloudflare.com/hyperdrive/platform/limits/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/). The account subscriptions response returned a zone-scoped Free plan, which does **not** establish the Workers subscription. The account setting `default_usage_model=standard` also does not prove a paid subscription. Counts fit even the published Free ceilings; no count-driven Cloudflare upgrade or cleanup is needed. This does not certify future runtime/query/storage consumption. D1 reported aggregate file size 1,167,360 bytes, below the Free 5 GB account allowance.

### Cloudflare resource names and IDs

All D1 databases:

| Remote name | ID | Deployed step use |
| --- | --- | --- |
| learn-mcp-step-04-auth | ab95cbf6-db02-4315-9fae-7ff3f6d9d3b4 | 04 |
| learn-mcp-step-05-auth | 4352691f-bb82-4528-8a56-c5bca7be5f78 | 05 and 06 share this database |
| learn-mcp-step-07-auth | bfa809fd-c464-4155-8528-559af63587a3 | 07 |
| learn-mcp-step-08-auth | 2744bb96-8c5d-4a19-9d32-4ea228928c8a | 08 |
| asnexa-leads | b84081dc-0c49-4d0b-89ca-9f5f3478964a | Outside bootcamp |

All KV namespaces:

| Remote name | ID | Deployed step use |
| --- | --- | --- |
| NOTES | 3c6597392a614671a2d5f075b75c35a2 | 02 |
| NOTES_preview | 29886146283047f9b1219181eea92df9 | Preview |
| NOTES_STEP03 | dceef43d16eb4c76b1487a1f42c9c340 | 03 |
| NOTES_STEP03_preview | 39433c5df55d4e948f9e935ef3ddd20b | Preview |
| NOTES_STEP04 | c57b824034e04b68bd0eaddd4865907a | Not bound to deployed 01–08 |
| learn-mcp-step-04-notes | 73834cefbf104e46b3de9b639d47619f | 04 |
| learn-mcp-step-04-notes_preview | 1f8a0f827db6424d9a26cd411a013dbe | Preview |
| learn-mcp-step-05-notes | b1a0ec2100384007a8b6ce25a5c2efc6 | Not bound to deployed 01–08 |
| learn-mcp-step-05-notes_preview | a7c28a186ca74227a3fb4c85efc30b80 | Preview |
| learn-mcp-step-07-kv | 77448e10a7c54bfeaffb72cc60016be2 | 07 |
| learn-mcp-step-08-settings | 8988bd5f369443b683d5f13ce074e744 | 08 |

All Hyperdrive configurations:

| Remote name | ID | Origin endpoint ID | Database |
| --- | --- | --- | --- |
| step-06-neon | 74fef161c2ad4c5aa9df412a7eda72f5 | ep-young-mode-beol04mh | neondb |
| learn-mcp-step-07-shared | 4f09a7727a7c47d6b2ad80aa44862480 | ep-lucky-meadow-bet0j9gt | step07_shared |
| learn-mcp-step-07-enterprise | 226a548366514511923a76f7b0524fe4 | ep-lucky-meadow-bet0j9gt | step07_enterprise |
| learn-mcp-step-08-shared | a6361a3789884a148ab0182bdf2bae47 | ep-bitter-cloud-be42j3jh | step07_shared |
| learn-mcp-step-08-enterprise | 7a1d7531ce1744e18863695bb09cb194 | ep-bitter-cloud-be42j3jh | step07_enterprise |

Both Step 08 configurations use role `stockroom_connector`, port 5432, query caching disabled and origin connection limit 20. Step 06's Hyperdrive currently points to the Step 05 dev branch endpoint; this is an observed earlier-step mismatch, not changed here.

Worker script IDs are their names:

| Name | API script ID |
| --- | --- |
| learn-mcp-step-01 | learn-mcp-step-01 |
| learn-mcp-step-02 | learn-mcp-step-02 |
| learn-mcp-step-03 | learn-mcp-step-03 |
| learn-mcp-step-04 | learn-mcp-step-04 |
| learn-mcp-step-05 | learn-mcp-step-05 |
| learn-mcp-step-06 | learn-mcp-step-06 |
| learn-mcp-step-07 | learn-mcp-step-07 |
| learn-mcp-step-08 | learn-mcp-step-08 |
| asnexa | asnexa |

### Step 08 comparison baseline

Compared remote resource listings, deployed Worker settings and `../step-08-semantic-search-pgvector/cloudflare.config.ts`:

| Binding / identity | Local expected ID | Remote ID | Comparison |
| --- | --- | --- | --- |
| Worker | learn-mcp-step-08 | learn-mcp-step-08 | Match |
| AUTH_DB | 2744bb96-8c5d-4a19-9d32-4ea228928c8a | 2744bb96-8c5d-4a19-9d32-4ea228928c8a | Match |
| SETTINGS_KV | 8988bd5f369443b683d5f13ce074e744 | 8988bd5f369443b683d5f13ce074e744 | Match |
| HYPERDRIVE | a6361a3789884a148ab0182bdf2bae47 | a6361a3789884a148ab0182bdf2bae47 | Match |
| ENTERPRISE_HYPERDRIVE | 7a1d7531ce1744e18863695bb09cb194 | 7a1d7531ce1744e18863695bb09cb194 | Match |

No prior Neon branch-ID table existed in this HANDOFF or PLAN. The following is the first verified remote baseline; an earlier table outside these files has not been independently compared.

### Neon projects, branches and endpoints

Organization `org-steep-shadow-21091402` reports plan `free`. Two visible projects: `learn-mcp` (`summer-wind-79958403`) with 7 branches, and `MCP` (`shy-frog-40979737`) with 1 archived branch. No separate enterprise project was found. Shared and enterprise Step 08 databases are on the **same branch and endpoint**, as shown by Hyperdrive origins.

| Project ID | Branch name | Branch ID | Endpoint ID | Logical bytes |
| --- | --- | --- | --- | ---: |
| summer-wind-79958403 | main | br-proud-meadow-befvt06x | ep-curly-star-bea4g5w0 | 32,014,336 |
| summer-wind-79958403 | step-05 | br-soft-dream-beejlf0l | ep-morning-snow-benlt7eb | 32,071,680 |
| summer-wind-79958403 | step-05-dev | br-super-haze-be4mrr3k | ep-young-mode-beol04mh | 50,806,784 |
| summer-wind-79958403 | step-06 | br-broad-dew-be5cegcx | ep-withered-unit-beq8wump | 42,762,240 |
| summer-wind-79958403 | step-07-multi-tenancy | br-calm-queen-bee0ts6t | ep-lucky-meadow-bet0j9gt | 77,635,584 |
| summer-wind-79958403 | step-08-semantic-search-pgvector | br-polished-dream-bexoq4hj | ep-sweet-surf-be2xidyu | 78,036,992 |
| summer-wind-79958403 | createdb step08_test | br-winter-darkness-bei2iv97 | ep-bitter-cloud-be42j3jh | 97,615,872 |
| shy-frog-40979737 | production (archived) | br-crimson-heart-bdbl9mbr | ep-dark-meadow-bdzxp2bv | 32,014,336 |

Step 08 named branch endpoint: `ep-sweet-surf-be2xidyu.c-9.us-east-2.aws.neon.tech`.

Step 08 **deployed shared and enterprise origin**: `ep-bitter-cloud-be42j3jh.c-9.us-east-2.aws.neon.tech`, branch `br-winter-darkness-bei2iv97`. Its parent is `br-polished-dream-bexoq4hj`. This origin is a live dependency even though its name contains `test`; do not reset it, run destructive tests against it, or treat it as disposable cleanup. The correct cloning source must be confirmed by ID before provisioning. No source was silently selected or changed.

All returned endpoints were idle. `learn-mcp` endpoints have min/max 0.25 CU; `MCP` has 0.25–2 CU. Endpoint metadata reads do not prove application/database health.

### Neon usage and capacity gate

Published Free allowances: 100 projects; 10 branches/project; 100 CU-hours/project/month; 1 GB Postgres storage/project and 20 GB account total. [Neon plan limits and rates](https://neon.com/docs/introduction/plans).

The billing-period usage request to `GET /consumption_history/v2/projects` was rejected: `This endpoint is not available. It is included with Launch plans and above.` Authentication works; this is a plan restriction. Current billing-period compute and billed storage therefore remain **UNVERIFIED**, not zero.

Metadata observations only: project `synthetic_storage_size=0` and `cpu_used_sec=0` are not credible substitutes for billing usage; branches have nonzero logical sizes and compute counters. Every listed branch is below the API's 1,073,741,824-byte branch limit. Logical sizes share ancestry and must not be summed as billed storage. Branch compute counters lack a verified billing-period scope, so they are not used to assert remaining CU-hours. Both projects report quota reset `2027-01-01T00:00:00Z`.

**Requested four-branch shape does not fit:** `7 + 4 = 11`, exceeding Free's 10 branches in `summer-wind-79958403` by one. The other project's spare branch capacity cannot be used for a normal child branch of this project's Step 08 source. A separate enterprise project and data transfer would be a new scope, not an existing resource.

Options for a later explicit decision, none performed:

- Preserve the existing shared/enterprise database layout with just `step-09` and `step-09-test`: 7 + 2 = 9 branches. Each branch contains both databases. This changes the requested four-branch shape and needs approval; usage must still be checked.
- For four branches on Free, free **at least one branch slot in this project** first. No branch is established safe to delete: preserve graded steps, ancestors and the live Step 08 origin. No cleanup is proposed as executable until a specific unused branch is proven and separately approved.
- Upgrade to Launch: 11 branches means one extra branch at **$1.50 per full branch-month**, prorated hourly, plus usage charges across the upgraded organization: **$0.106/CU-hour**, **$0.35/GB-month** data storage, and **$0.20/GB-month** instant-restore history, with other applicable usage charges. There is no minimum monthly fee. An exact total invoice cannot be calculated without usage and future runtime; $1.50 is only the incremental branch charge. No upgrade or spending is authorized.

**STOP: no provisioning until branch shape/source and usage headroom are resolved and approved.**

### Manual dashboard verification for unavailable usage

1. Open [Neon Console](https://console.neon.tech), select organization **AsNexa** (`org-steep-shadow-21091402`), then **Billing**. Record the current plan and billing-period dates; do not click Change plan.
2. Open **Usage** (or the usage section under Billing) for the current period. Select `learn-mcp`, then `MCP`; record compute CU-hours used/100, Postgres storage used/1 GB, and total account storage used/20 GB. Record any limit-reached banner and the reset date. If the organization usage page does not expose Free usage, open each project's **Dashboard** usage panel. Do not use the Monitoring CPU graph as monthly CU-hours.
3. In each project's **Branches**, include archived branches and compare names/IDs with the table. Open both Step 08-related branches; inspect **Computes** and compare endpoint IDs. Copy identifiers or endpoint hostnames only; do not copy a connection string or reveal a password.
4. For Cloudflare subscription confirmation, open [Cloudflare Dashboard](https://dash.cloudflare.com), select account `41566f0c33e02e38d14eade2ca1f0dc9`, then **Workers & Pages** and its plan/usage panel; also inspect **Manage account → Billing → Subscriptions** for the Workers subscription. A domain's Free plan is not the Workers plan.
5. For a manual Cloudflare inventory recheck, open **Storage & databases → D1**, **KV**, and **Hyperdrive** in this account. Include all list pages and preview namespaces. In **Workers & Pages**, filter to Workers and compare the nine script names. Open Step 08 **Settings → Bindings** and compare all four IDs above. Read only; no Create, Edit, Delete, Reset or Deploy actions.

### Proposed later order — one confirmation per resource

This is a gated proposal, not permission to execute. First resolve capacity, dashboard usage and the Step 08 source-ID discrepancy. If retaining four branches, obtain the required capacity before the first create. Recheck counts immediately before provisioning.

1. Confirm only creation of shared `step-09` in `summer-wind-79958403`, naming the approved source branch ID. Record the returned new ID and verify ancestry. No migration or endpoint activation bundled into approval.
2. Confirm only creation of shared `step-09-test` as an independent sibling from the same approved source. Record its ID. This is the only shared target permitted for destructive DB tests later.
3. Confirm only creation of `step-09-enterprise` from the approved source ID in the same project (there is no existing enterprise project). Record its ID. The branch clone initially contains all source databases; selecting the enterprise database does not remove the others.
4. Confirm only creation of `step-09-enterprise-test` as a separate sibling. Record its ID. This is the enterprise destructive-test target later. If the two-branch alternative is approved, omit steps 3–4 explicitly and use the separate databases within the two approved branches.
5. After all branches exist, obtain a separate confirmation to reset `stockroom_connector` on **each new branch**, one branch at a time. PostgreSQL roles are branch-wide, not per database. Never reset this role on either Step 08-related branch. No password operation happens during this inventory.
6. Later credential proof: use a local non-logging helper and protected local credential storage, never chat or command-line password arguments. Compare the newly generated password with the existing Step 08 credential in memory and emit only `different=true`. Prove the new credential authenticates to its new endpoint, and the old Step 08 credential is rejected there with an authentication failure (a network failure is inconclusive). Verify the unchanged Step 08 credential still works on its original endpoint. Use fresh direct connections with password authentication, not passwordless CLI access or pooled sessions; emit only pass/fail, never passwords, hashes, URLs with credentials, or raw driver errors. Endpoint creation, if needed for this proof, is a separately approved compute resource after branch creation, with CU limits and autosuspend reviewed. No DDL or tests are part of this proof.
7. Only in the separately approved deploy phase: confirm the new D1 database; then confirm the new KV namespace; then confirm shared Hyperdrive; then enterprise Hyperdrive. Each Hyperdrive must use its new branch endpoint and rotated connector credential with query caching disabled. Confirm each resource independently and record its ID before continuing.
8. Review the Step 09 Worker name and binding IDs; confirm Worker creation separately. Handle each required secret separately through a protected local mechanism. If creating the Worker requires an initial upload, disclose that creation and deployment are coupled and obtain approval before that action. Any auth/business migrations require their own later approval. Final deployment is a separate explicit confirmation after config/build review; do not deploy Step 08 or overwrite its resources.

### Before/after checklist

- [x] Cloudflare counts and Step 01–08 names/IDs recorded from remote lists and deployed bindings.
- [x] Step 08 local resource IDs match remote IDs in the comparison table.
- [x] Neon projects, branch IDs and endpoint IDs recorded; no separate enterprise project found.
- [x] Live Step 08 origin differs from the named Step 08 branch; both recorded.
- [ ] Dashboard billing-period compute/storage figures recorded and headroom established.
- [x] Two-branch scope explicitly approved on 2026-12-27; see latest comparison above.
- [ ] Exact source branch ID approved before any clone.
- [ ] After any later approved operation, repeat read-only inventory and compare Step 08's Worker, D1, KV, both Hyperdrive IDs, both origin database mappings and origin branch/endpoint against this baseline.
- [ ] Record all new Step 09 IDs separately; verify test branch IDs differ from Step 08 and live Step 09 IDs before enabling destructive tests.
- [ ] After separately approved password resets, record only authentication proof booleans; preserve Step 08 access.
- [ ] Recheck Step 08 Git diff/status and remote bindings; resource IDs alone do not prove data or credentials unchanged.

**Inventory phase outcome: blocked for provisioning; awaiting user review. No remote mutation performed.** Historical remediation evidence follows.

**Current status:** the approved narrow identity correction is complete: the MCP server now advertises learn-mcp-step-09 version 0.9.0. See the final section for current raw verification and scan evidence. Wrangler remains authoritative. Phase 01 and Phase 02 remain NOT APPROVED; no provisioning or real deployment was performed.

Date: 2026-12-26. **Phase 01 NOT APPROVED. Phase 02 NOT APPROVED.**
This replaces the stale install handoff. No production widgets, MCP resources, tool changes, deployment, database changes, commits or pushes were made. The temporary widget was only the explicitly authorized build smoke test and has been removed.

## Gate marks

| Gate | Mark | Evidence / limitation |
| --- | --- | --- |
| 1. Copied evidence cleanup | PASS | Eight old result files scanned before deletion, including ignored logs; reference search returned no matches. Both retained eval files are source inputs. |
| 2. Wrangler/cf contradiction | PASS | Exact requirements quoted below; Wrangler 4.177.0 verified and declared; cf 1.1.0 retained only for the derived Vite/Vitest adapter; parity guard passes (see config-drift follow-up). |
| 3. Exact dependency pins / lockfile | PASS | 26 exact direct pins match root lock entries and resolved versions; install and npm ls exited 0. |
| 4. Single HTML smoke build | PASS | One 218,609-byte HTML file; JS and CSS inlined; no HTML src/href dependencies; temporary folder removed. |
| 5. Complete requirements coverage | PASS | 193 populated rows. All 12 supplied R01–R12 requirements, historical statuses and original phases preserved exactly, with the requested derived-plan source label and official-row overlap references. Traceability passes; implementation is not claimed complete. |
| 6. Typecheck / non-database baseline | PASS | Typecheck exit 0; Vitest 40 passed, 1 skipped, matching the baseline. Two additional non-database Node files each exited 0. |
| 7. Scope / Git / phase boundary | PASS | Root status and diff stat shown; all changed source/config/document files remain in Step 09; application source and vite.config.ts unchanged. |
| Phase 01 approval | NOT APPROVED | User approval is still required; gate 5 now passes traceability. |
| Phase 02 approval | NOT APPROVED | No production implementation started. |

## Pre-deletion scan and retained inputs

Scanned every file under the approved old regression-results directory (seven files, including both `.log` files) and the separate old diagnostics JSON (one file). Used `rg --hidden --no-ignore` before deleting. Raw matched values were never printed.

- Connection-string matches: 0.
- Token/secret/password/API-key assignment or bearer/JWT matches: 0.
- Org/company/tenant markers: 338 matching lines. Values withheld as `[REDACTED]`; this count includes fixture labels and field/metric names, not 338 distinct real companies.
- UUID matches: 0.
- Hostname matches: 0. A broader DNS-like scan found ten filename/code-identifier matches only, not network hosts.

These are pattern-scan findings, not proof that every possible secret format was absent. The eight files were deleted only after the redacted findings were reported. Searches outside the deletion targets, including hidden source files and ignored logs but excluding dependency/generated directories, returned no references; no consumer needed changing. The same search after deletion returned no matches.

Retained `evals/retrieval.json`: source fixture containing documents, questions, expectations and thresholds consumed by the eval runner. Retained `evals/index-explain.sql`: parameterized SQL input, not an EXPLAIN result dump. It includes index creation and must only be run against an approved target; it was not executed here.

## Wrangler versus cf: exact source text

AGENTS.md, Tech stack, TypeScript tooling:

> TypeScript 7 for type-checking only (`noEmit`), while Wrangler bundles the code with esbuild. Types come from `wrangler types` (a `typecheck` script runs `wrangler types && tsc`), with `@types/node` installed and the tsconfig using `moduleResolution: "bundler"` and `isolatedModules`. Each step sets `compatibility_date` to the day it is created, and adds no `nodejs_compat` flag, because Node.js compatibility is on by default from 2026-08-04

AGENTS.md, Tech stack, Hosting:

> Cloudflare Workers (deployed with Wrangler)

AGENTS.md, Working in a step:

> If a step's `package.json` defines different scripts, follow that file. When you create a step, provide `dev`, `test`, `deploy` and (from step 9) `build:widgets` scripts so the commands stay the same across steps.

The command examples in that section say exactly:

```bash
npm run dev          # local Worker (wrangler dev)
npm test             # tests, once a step has them
npm run deploy       # wrangler deploy
```

The inherited Step 08 package.json and pre-remediation Step 09 package.json used exactly:

```json
"dev": "cf dev",
"deploy": "cf deploy",
"typecheck": "cf workers types && tsc"
```

The retained `cloudflare.config.ts` starts with:

```ts
import { bindings, defineConfig } from "cf/config";
```

Resolution: the general instruction to follow package scripts does not remove the explicit Wrangler typechecking and deployment requirements. Step 09 now declares verified `wrangler@4.177.0` and uses `wrangler dev`, `wrangler deploy`, and `wrangler types && tsc`. TypeScript now includes Wrangler's `worker-configuration.d.ts`, which is ignored and regenerated.

Both **packages** remain justified: Wrangler satisfies the explicit stack requirement; `cf@1.1.0` supplies `cf/config` to the existing typed configuration checked by TypeScript and used by the existing Cloudflare test setup. Both CLIs are not required to run in sequence. AGENTS.md does not demand removing cf, so it was retained. Neither the typed configuration nor the existing Worker Vite configuration was rewritten. The production `build:widgets` script and predeploy hook remain planned for the unapproved implementation phase; the temporary smoke build does not fulfill that production requirement.

## Registry verification and install

Successful `npm view` results:

```text
npm view wrangler@4.177.0 version --json
"4.177.0"
npm view vite@8.4.6 version --json
"8.4.6"
npm view @modelcontextprotocol/ext-apps@2.2.0 version peerDependencies --json
version: 2.2.0
peers: zod ^4.2.0; react/react-dom ^17.0.0 || ^18.0.0 || ^19.0.0;
       @modelcontextprotocol/core, client, server ^2.0.0
npm view @vitejs/plugin-react@6.4.0 version peerDependencies peerDependenciesMeta --json
version: 6.4.0
vite peer: ^8.0.0
optional peers: oxc-transform-react >=0.152.0 <0.165.0;
               @rolldown/plugin-babel ^0.1.7 || ^0.2.0 || ^0.3.0;
               babel-plugin-react-compiler ^1.0.0
```

The sandboxed registry attempt failed with DNS `EAI_AGAIN`; the approved network-enabled registry query succeeded. No version was inferred from that failed attempt.

```text
npm install --ignore-scripts --cache /tmp/step09-npm-cache --no-audit --no-fund
added 16 packages, removed 9 packages, and changed 52 packages in 35s
exit: 0
```

No `--force` or `--legacy-peer-deps`. No peer warnings in the successful install. The npm update notice was informational. All direct dependency ranges were replaced with exact pins, including the previously ranged Cloudflare test plugin, Miniflare and pg. Transitive packages remain represented by the regenerated lockfile rather than redundantly declared as direct dependencies.

```text
learn-mcp-step-09@0.9.0 /home/awais/Dev/projects/McP_Hackathon/learn-mcp/step-09-generative-ui-mcp-apps
├── @better-auth/cimd@1.7.29
├── @better-auth/core@1.7.29
├── @better-auth/mcp@1.7.29
├── @better-auth/oauth-provider@1.7.29
├── @cloudflare/vite-plugin@2.0.3
├── @cloudflare/vitest-plugin@1.11.3
├── @modelcontextprotocol/ext-apps@2.2.0
├── @modelcontextprotocol/server@2.4.0
├── @types/node@24.19.4
├── @types/pg@8.23.1
├── @types/react-dom@19.3.0
├── @types/react@19.3.4
├── @vitejs/plugin-react@6.4.0
├── agents@0.34.1
├── better-auth@1.7.29
├── cf@1.1.0
├── miniflare@5.20261208.1
├── pg@8.23.1
├── react-dom@19.3.1
├── react@19.3.1
├── typescript@7.0.2
├── vite-plugin-singlefile@2.3.4
├── vite@8.4.6
├── vitest@4.1.12
├── wrangler@4.177.0
└── zod@4.6.7

exit: 0
```

## Temporary React HTML smoke build

Created `widgets/_smoke/` with an HTML entry, a minimal React TSX entry and a small CSS file. The entry rendered a paragraph using `createRoot` from `react-dom/client`. No MCP APIs or sales tools were added or invoked.

Separate `widgets/_smoke/vite.widgets.config.ts` (the existing `vite.config.ts` was unchanged):

```ts
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react(), viteSingleFile()],
  build: { outDir: "dist", emptyOutDir: true },
});
```

Build command and output:

```text
./node_modules/.bin/vite build --config widgets/_smoke/vite.widgets.config.ts
vite v8.4.6 building client environment for production...
transforming...
✓ 15 modules transformed.
rendering chunks...
[plugin vite:singlefile] Inlining: index-CCv3V_fU.js
[plugin vite:singlefile] Inlining: style-DASpf1Q2.css
computing gzip size...
widgets/_smoke/dist/index.html  218.60 kB │ gzip: 68.57 kB
✓ built in 121ms
exit: 0
```

Distribution listing and checks:

```text
widgets/_smoke/dist/index.html 218609 bytes
Total files: 1
HTML count: 1
Parsed HTML src/href attributes: []
rg -n -i "\b(src|href)\s*="  # HTML markup, inline script bodies excluded
matches: (none)
exit: 1 (expected no-match status)
```

The check parsed the full HTML with Python's HTMLParser and asserted no `src`/`href` attributes, then removed inline script bodies from the grep input so React runtime strings mentioning those attributes were not mistaken for external assets. The output contained both an inline script and inline stylesheet. `widgets/_smoke/` and the now-empty `widgets/` parent were removed after verification.

## Typecheck and baseline comparison

```text
WRANGLER_LOG_PATH=.wrangler/logs WRANGLER_SEND_METRICS=false npm run typecheck
> wrangler types && tsc
wrangler 4.177.0
Runtime types generated.
Types written to worker-configuration.d.ts
exit: 0
```

The first restricted attempt failed because Wrangler could not write its default global log or open a loopback socket. The successful rerun confined logs to Step 09 and allowed the local runtime-type generator socket. The Wrangler banner recommends cf; that upstream recommendation does not supersede this repository's explicit stack requirement. No deployment was performed.

```text
TEST_DATABASE_URL='' ./node_modules/.bin/vitest run
Test Files  7 passed | 1 skipped (8)
     Tests  40 passed | 1 skipped (41)
exit: 0
```

Baseline: 40 passed, 1 skipped. Current: 40 passed, 1 skipped. Delta: zero failures, zero lost passing tests. The skipped test explicitly represents the unavailable Postgres integration suite. The empty environment value overrides any local test-file value, selecting the non-database configuration.

Also ran the two database-free Node test files individually:

```text
node --experimental-strip-types --test test/node/retry-connect.test.ts
pass 1 file; fail 0; exit 0
node --experimental-strip-types --test test/node/products.test.ts
pass 1 file; fail 0; exit 0
```

The Node runner reported file-level counts; these are additional checks, not part of the 40-test Vitest baseline. Database integration tests, retrieval evals and real-client tests were not run and are not claimed as passing.

## Requirements and next decision

`REQUIREMENTS.md` has 193 populated rows and eight columns, including official README/SUBMITTING.md overlap references. The user supplied the original R01–R12 text; each requirement, historical status and original phase was preserved exactly, with source "Phase 1 discovery plan (derived planning items, not an official document)". All 12 rows remain separate. The other 181 rows remain present. No different current phase numbering is established in PLAN.md; original phase numbers are retained without inventing a remapping. Gate 5 now passes traceability, not implementation acceptance.

Wait for explicit phase approval. Do not start production widgets, register resources, change tools, create infrastructure or deploy based on this handoff.

## Configuration comparison and re-verification (2026-12-26)

The configurations agree on Worker name (`learn-mcp-step-09`), entrypoint (`src/index.ts`), compatibility date (`2026-12-13`), enabled observability, the AI binding, D1 binding/name/placeholder ID, KV binding/placeholder ID and both Hyperdrive binding names/placeholder IDs. Neither declares compatibility flags. They are not fully equivalent:

| Setting | cloudflare.config.ts | wrangler.jsonc | Implication |
| --- | --- | --- | --- |
| Local Hyperdrive connections | Both bindings have dev.connectionString, resolved from local environment by scripts/env.ts, with placeholder fallbacks. | Neither has localConnectionString. | Wrangler does not run that TypeScript loader; local Hyperdrive needs Wrangler-supported local settings. A successful typecheck does not verify database connectivity. |
| Auth secret declarations | BETTER_AUTH_SECRET and BETTER_AUTH_URL use bindings.secret(). | No corresponding declarations. | Wrangler requires separately supplied local/deployed secrets; generated Env did not include these two names. Declaration alone does not provision a secret. |
| workers.dev | Explicit workersDev: true. | workers_dev omitted; no routes configured. | The current Wrangler default enables workers.dev without routes, so behavior currently agrees; explicitness differs. |

The configs can drift independently: changing a name, date or binding in one does not update the other. No configuration was changed during this follow-up. Resource IDs remain placeholders; no deployment readiness claim is made.

For the current package scripts, `wrangler dev`, `wrangler deploy` and `wrangler types` read **wrangler.jsonc**, not `cloudflare.config.ts`. Confirmed against installed Wrangler 4.177.0's resolver in `node_modules/wrangler/wrangler-dist/cli.js`: it searches for wrangler.json, wrangler.jsonc or wrangler.toml, and does not load cf/config. There is no competing wrangler.json or wrangler.toml in this step and no `.wrangler/deploy/config.json` redirect. No script passes a config override. `cloudflare.config.ts` remains a separate cf configuration and is included in TypeScript checking; typechecking it does not make Wrangler consume it. See [Cloudflare Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/).

Re-ran from Step 09:

```text
WRANGLER_LOG_PATH=.wrangler/logs WRANGLER_SEND_METRICS=false npm run typecheck
> wrangler types && tsc
wrangler 4.177.0
Runtime types generated.
Types written to worker-configuration.d.ts
exit: 0
```

This proves Wrangler type generation and tsc pass together. It does not prove equivalence between the configurations or live binding availability. No dev server or deployment was started.

Step 08 scoped Git proof, run from the repo root:

```text
$ git diff --stat -- step-08-semantic-search-pgvector
$ git status --short -- step-08-semantic-search-pgvector
```

Both commands exited 0 with empty output: no tracked diff and no staged, unstaged or untracked changes reported for Step 08 (ignored files are outside this check). Phase 02 remains unstarted and unapproved.


## Approved config-drift follow-up (2026-12-26)

Scope completed: configuration only, plus matching examples, Env declarations and evidence. No Phase 02 implementation, provisioning, database operation, deployment, commit or push. Phase 01 and Phase 02 remain **NOT APPROVED**. The previous two-config comparison is historical, not the current setup.

### Canonical config and actual consumers

`wrangler.jsonc` is the only editable source of deployment settings. `cloudflare.config.ts` reads it and maps the settings into `cf/config` bindings for the installed plugins; there are no separately copied worker names, dates or resource IDs. The file currently uses valid JSON (a subset of JSONC); keep that format because the adapter uses JSON.parse. A malformed/commented file fails the guard instead of silently diverging.

The source grep found the import in cloudflare.config.ts plus historical documentation/comments. Package scripts use Wrangler; scripts and tests do not independently import the old config. TypeScript checks it through `*.ts`. Vite's `cloudflare()` loads it implicitly; the integration Vitest branch uses `cloudflareTest({ config: true })`, which also loads it implicitly. The database-disabled unit branch does not exercise that integration loader.

Installed-code grep evidence:

```text
$ rg -n 'cloudflare\.config|cf/config' node_modules/@cloudflare/vite-plugin/dist/index.mjs
937:const CONFIG_FILENAME = "cloudflare.config.ts";
944:const CONFIG_PACKAGE = "cf/config";
$ rg -n 'newConfig|loadNewConfig' node_modules/@cloudflare/vitest-plugin/dist/pool/index.mjs
15974: const newConfig = normalizeNewConfigOption(options.config);
15982: if (newConfig !== void 0) {
15983:   configPath = path$1.resolve(rootPath, newConfig.configPath);
15984:   cloudflareConfig = await loadNewConfig(configPath, mode, envDir);
```

Temporarily renamed cloudflare.config.ts, resolved the existing Vite build config without building/deploying, then restored it in a finally block:

```text
$ node --input-type=module -e 'import { resolveConfig } from "vite"; await resolveConfig({}, "build");'
Error: Found `wrangler.jsonc` but no `cloudflare.config.ts`. The Cloudflare Vite plugin no longer reads Wrangler configuration files, so this configuration would be ignored. Run `npx cf migrate --bundler vite` to generate `cloudflare.config.ts`.
exit: 1
```

Therefore cf 1.1.0 and its import remain necessary with Vite plugin 2.0.3; no migration command was run. The restored adapter passes Vite config resolution with automatic type generation and remote bindings disabled. `npm run check:config` compares the actual exported adapter with Wrangler for worker name, entrypoint, compatibility date, binding names and resource IDs, plus workers.dev, observability, secret names and local connections. Both typecheck and npm test run it first. Independent mutation probes changed the actual adapter then restored it:

```text
worker name mutation: exit 1 (expected 1)
entrypoint mutation: exit 1 (expected 1)
compatibility date mutation: exit 1 (expected 1)
binding name mutation: exit 1 (expected 1)
resource ID mutation: exit 1 (expected 1)
Vite Cloudflare plugin resolves restored adapter: PASS
exit: 0
```

### Ported settings

- Both Hyperdrive bindings have placeholder-only `localConnectionString` values. `.dev.vars.example` lists `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_<BINDING_NAME>` overrides and explicitly says to export them into the CLI process environment. Merely copying them into .dev.vars does not populate process.env. The adapter honors the same overrides. DATABASE_URL remains a script input, not an implicit Wrangler override.
- `secrets.required` declares BETTER_AUTH_SECRET and BETTER_AUTH_URL; values remain outside config. Wrangler generates both string types, so duplicate hand declarations were removed from src/env.d.ts. Other database URLs in the example are for scripts; secrets.required filters what Wrangler loads as Worker secrets.
- `workers_dev: true` is explicit. Resource IDs remain placeholders; local database connectivity and deployed secrets are not verified.

Current official docs checked: [Hyperdrive local development](https://developers.cloudflare.com/hyperdrive/configuration/local-development/), [Wrangler Hyperdrive setup](https://developers.cloudflare.com/hyperdrive/get-started/), [required secrets and type generation](https://developers.cloudflare.com/changelog/post/2026-03-24-secrets-config-property/). Installed Wrangler's applyHyperdriveEnvVars reads the override from process.env, corroborating the export requirement.

### Raw validation output

Commands ran inside Step 09 with WRANGLER_LOG_PATH=.wrangler/logs, WRANGLER_SEND_METRICS=false and TEST_DATABASE_URL='' (no database access). Initial typecheck found a Node/Worker URL type conflict in the adapter; importing URL from node:url fixed it. Final output follows (terminal color codes removed only).

```text
$ npm install --ignore-scripts --cache /tmp/step09-npm-cache --no-audit --no-fund

up to date in 244ms

exit: 0

$ npm ls --depth=0
learn-mcp-step-09@0.9.0 /home/awais/Dev/projects/McP_Hackathon/learn-mcp/step-09-generative-ui-mcp-apps
├── @better-auth/cimd@1.7.29
├── @better-auth/core@1.7.29
├── @better-auth/mcp@1.7.29
├── @better-auth/oauth-provider@1.7.29
├── @cloudflare/vite-plugin@2.0.3
├── @cloudflare/vitest-plugin@1.11.3
├── @modelcontextprotocol/ext-apps@2.2.0
├── @modelcontextprotocol/server@2.4.0
├── @types/node@24.19.4
├── @types/pg@8.23.1
├── @types/react-dom@19.3.0
├── @types/react@19.3.4
├── @vitejs/plugin-react@6.4.0
├── agents@0.34.1
├── better-auth@1.7.29
├── cf@1.1.0
├── miniflare@5.20261208.1
├── pg@8.23.1
├── react-dom@19.3.1
├── react@19.3.1
├── typescript@7.0.2
├── vite-plugin-singlefile@2.3.4
├── vite@8.4.6
├── vitest@4.1.12
├── wrangler@4.177.0
└── zod@4.6.7


exit: 0

$ npm run typecheck

> learn-mcp-step-09@0.9.0 typecheck
> npm run check:config && wrangler types && tsc


> learn-mcp-step-09@0.9.0 check:config
> node --experimental-strip-types scripts/check-config.mjs

Config parity passed: worker name, entrypoint, date, workers.dev, observability, binding names, resource IDs, secrets and local Hyperdrive settings.

 ⛅️ wrangler 4.177.0
────────────────────
Generating project types...

interface __BaseEnv_Env {
	SETTINGS_KV: KVNamespace;
	AUTH_DB: D1Database;
	HYPERDRIVE: Hyperdrive;
	ENTERPRISE_HYPERDRIVE: Hyperdrive;
	AI: Ai;
	BETTER_AUTH_SECRET: string;
	BETTER_AUTH_URL: string;
}
declare namespace Cloudflare {
	interface GlobalProps {
		mainModule: typeof import("./src/index");
	}
	interface Env extends __BaseEnv_Env {}
}
interface Env extends __BaseEnv_Env {}
type StringifyValues<EnvType extends Record<string, unknown>> = {
	[Binding in keyof EnvType]: EnvType[Binding] extends string ? EnvType[Binding] : string;
};
declare namespace NodeJS {
	interface ProcessEnv extends StringifyValues<Pick<Cloudflare.Env, "BETTER_AUTH_SECRET" | "BETTER_AUTH_URL">> {}
}

Generating runtime types...

Runtime types generated.


✨ Types written to worker-configuration.d.ts

📖 Read about runtime types
https://developers.cloudflare.com/workers/languages/typescript/#generate-types
📣 Remember to rerun 'wrangler types' after you change your wrangler.jsonc file.

▲ [WARNING] USE `cf`, THE CLOUDFLARE CLI

  `cf` 1.0 is now Cloudflare's recommended default CLI.
  Use it alongside Wrangler for account and platform resource tasks, and find commands in plain language.
  For Workers, `cf` offers typed configuration and reusable builds.
  
  Global install (`npm install -g cf@latest`) or read-only migration preview (`npx cf migrate --dry-run`).
  Each option requires explicit user approval before running or installing `cf` or changing the project.
  Read the docs at https://developers.cloudflare.com/cf/
  Set WRANGLER_HIDE_BANNER=true to hide the Wrangler banner.



exit: 0

$ ./node_modules/.bin/vitest run

 RUN  v4.1.12 /home/awais/Dev/projects/McP_Hackathon/learn-mcp/step-09-generative-ui-mcp-apps


 Test Files  7 passed | 1 skipped (8)
      Tests  40 passed | 1 skipped (41)
   Start at  18:55:59
   Duration  902ms (transform 412ms, setup 0ms, import 3.11s, tests 99ms, environment 1ms)


exit: 0
```

Separate temporary React HTML smoke build; temporary files removed afterward:

```text
vite v8.4.6 building client environment for production...
transforming...
✓ 15 modules transformed.
rendering chunks...
[plugin vite:singlefile] 

[plugin vite:singlefile] Inlining: index-B66B0NGO.js
[plugin vite:singlefile] Inlining: style-CRmdtN5Z.css
computing gzip size...
widgets/_smoke/dist/index.html  218.44 kB │ gzip: 68.44 kB

✓ built in 141ms

exit: 0
Total files: 1; HTML bytes: 218440; src/href attributes: []
Inline script and style: PASS
```

The database-free Node retry-connect and products tests also each passed with exit 0 (one file each, zero failures). Database integration, retrieval evals and live-client tests were not run.

### Secret and identifier scans

The first credential-pattern invocation lacked `-e` before a leading hyphen and exited 2; that was not a successful scan. The corrected invocation below exited 1 (no matches). Broad connection/assignment matches were reviewed: placeholders/examples, the known local test secret, a type declaration and a token setup instruction; no real credential found by these patterns. Values are redacted in the broad grep output. This is not a guarantee against every possible secret format. Scope includes hidden/ignored source and local env files, excludes installed/generated dependencies, types and Wrangler logs.

Corrected copied Step 08 examples in .dev.vars.example, .env.test.example and inspector-demo's comment. Remaining documentation and migration references describe legitimate inheritance. **Historical application finding (resolved by the identity-only follow-up below):** src/index.ts advertised the previous step identity. It was not changed under the earlier config-only approval; deployment/resource IDs in Wrangler and the adapter are Step 09 placeholders. Do not treat this follow-up as full Step 09 readiness.

```text
$ rg -n --hidden --no-ignore -g '!node_modules/**' -g '!.wrangler/**' -g '!.cloudflare/**' -g '!worker-configuration.d.ts' -g '!package-lock.json' -e '-----BEGIN .*PRIVATE KEY-----|(?:sk_live_|sk_test_|ghp_|github_pat_)[A-Za-z0-9_]{16,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}' .
(no matches)
exit: 1; matching lines: 0

$ rg -n --hidden --no-ignore -g '!node_modules/**' -g '!.wrangler/**' -g '!.cloudflare/**' -g '!worker-configuration.d.ts' -g '!package-lock.json' -e 'postgres(?:ql)?://[^\s\x22\x27]+|(?:SECRET|TOKEN|PASSWORD|API_KEY)\s*[:=]\s*[^\s,;]+' .
./.env.test.example:3: [REDACTED match; source reviewed]
./wrangler.jsonc:26: [REDACTED match; source reviewed]
./wrangler.jsonc:31: [REDACTED match; source reviewed]
./vitest.config.ts:55: [REDACTED match; source reviewed]
./eval/run-eval.ts:64: [REDACTED match; source reviewed]
./.dev.vars.example:7: [REDACTED match; source reviewed]
./.dev.vars.example:19: [REDACTED match; source reviewed]
./.dev.vars.example:20: [REDACTED match; source reviewed]
./.dev.vars.example:23: [REDACTED match; source reviewed]
./.dev.vars.example:26: [REDACTED match; source reviewed]
./.dev.vars.example:34: [REDACTED match; source reviewed]
./.dev.vars.example:35: [REDACTED match; source reviewed]
./src/auth.ts:44: [REDACTED match; source reviewed]
./test/node/migrate.test.ts:29: [REDACTED match; source reviewed]
exit: 0; matching lines: 14

$ rg -n --hidden --no-ignore -g '!node_modules/**' -g '!.wrangler/**' -g '!.cloudflare/**' -g '!worker-configuration.d.ts' -g '!package-lock.json' -e '(?i)step[- _]?08|step 8' .
./HANDOFF.md:56:The inherited Step 08 package.json and pre-remediation Step 09 package.json used exactly:
./HANDOFF.md:252:Step 08 scoped Git proof, run from the repo root:
./HANDOFF.md:255:$ git diff --stat -- step-08-semantic-search-pgvector
./HANDOFF.md:256:$ git status --short -- step-08-semantic-search-pgvector
./HANDOFF.md:259:Both commands exited 0 with empty output: no tracked diff and no staged, unstaged or untracked changes reported for Step 08 (ignored files are outside this check). Phase 02 remains unstarted and unapproved.
./db/migrations/0011_policy_documents.sql:1:-- Step 08: rename semantic search tables for clarity.
./REQUIREMENTS.md:16:| R04 | Phase 1 discovery plan (derived planning items, not an official document) | Original five-phase plan | Auth, RBAC, tenant routing, PostgreSQL RLS | Retain the original planning item; see overlap rows. | Step 08 source located; regression tests pending | Phases 2, 4 | S09-023, S09-030, S09-064, S09-065; SUB-070, SUB-071, SUB-072, SUB-076 (isolation overlap) |
./REQUIREMENTS.md:17:| R05 | Phase 1 discovery plan (derived planning items, not an official document) | Original five-phase plan | Preserve pgvector retrieval and evaluations | Retain the original planning item; see overlap rows. | Source/tests located; execution pending | Phases 2, 4 | S09-025, S09-030; SUB-018 (inherited Step 08 baseline; retrieval/evals are not separately enumerated in Step 09) |
./REQUIREMENTS.md:44:| S09-020 | Step 09 README.md | What you will build / Stockroom’s ask | Build an orders table for the step 8 sales server. | Plan OrdersTable as a focused fixed widget. | Pending | Phase 02 or later; approval required | — |
./REQUIREMENTS.md:45:| S09-021 | Step 09 README.md | What you will build / Stockroom’s ask | Build a sales chart for the step 8 sales server. | Plan SalesChart as a focused fixed widget. | Pending | Phase 02 or later; approval required | — |
./REQUIREMENTS.md:46:| S09-022 | Step 09 README.md | What you will build / Stockroom’s ask | Build an order-entry form for the step 8 sales server. | Plan OrderForm as a focused fixed widget. | Pending | Phase 02 or later; approval required | — |
./REQUIREMENTS.md:49:| S09-025 | Step 09 README.md | Prerequisites | Complete step 8. | Learner verifies previous step and its evidence. | Not independently verified | Learner preparation | — |
./REQUIREMENTS.md:54:| S09-030 | Step 09 README.md | Build it with Claude Code: workflow / item 1 | Copy step 8 source and configuration into this step. | Audit the existing Step 09 copy; avoid imports across steps. | Pending | Phase 02 or later; approval required | — |
./REQUIREMENTS.md:59:| S09-035 | Step 09 README.md | Build it with Claude Code: workflow / item 1 | Create Neon branch step-09 from step-08. | Provision only in a later authorized infrastructure phase. | Pending | Phase 02 or later; approval required | — |
./REQUIREMENTS.md:121:| SUB-023 | SUBMITTING.md | 5. Deploy to your own accounts | Use the learner’s Neon project and one branch per step from step 5. | Provision step-09 from step-08 after approval. | Pending | Infrastructure / live verification; approval required | — |
./src/index.ts:2: * Step 08: tenant-scoped semantic search and sales tools on Neon.
./src/index.ts:109:    { name: "learn-mcp-step-08", version: "0.8.0" },
./README.md:47:Sales widgets for the step 8 server, each showing only the signed-in company's data: an orders table, a sales chart and an order-entry form. The model picks whichever fits the request.
./README.md:69:- [Step 8](../step-08-semantic-search-pgvector/)
./README.md:76:**1. Start a new thread for this step in your bootcamp's Claude project, then copy your step 8 code into `step-09-generative-ui-mcp-apps/`.**
./README.md:79:Copy my step-08 code into step-09-generative-ui-mcp-apps/ so I can build on it. Copy only the source and config files: skip README.md (this folder already has the bootcamp's README, which must not change), NOTES.md, node_modules/, .wrangler/, dist/ and .dev.vars. Then rename the Worker in the wrangler config to learn-mcp-step-09 so it deploys alongside my earlier steps instead of replacing them, run npm install, and confirm the project still builds. Then create a Neon branch named step-09 from my step-08 branch and point this step's database settings (the connection string in .dev.vars and as a secret, and Hyperdrive once the server uses it) at the new branch, so my earlier steps keep working while they are graded.
./README.md:148:← [Step 08: Search by Meaning with pgvector: Answers That Cite or Abstain](../step-08-semantic-search-pgvector/) · [Roadmap](../README.md#roadmap) · [Step 10: Skills over MCP](../step-10-skills-over-mcp/) →
exit: 0; matching lines: 22
```

### Step 08 scoped Git proof and approval boundary

```text
$ git diff --stat -- step-08-semantic-search-pgvector
exit: 0; output: (empty)
$ git diff -- step-08-semantic-search-pgvector
exit: 0; output: (empty)
$ git status --short -- step-08-semantic-search-pgvector
exit: 0; output: (empty)
```

These are tracked/untracked Git checks, not an assertion about ignored files. REQUIREMENTS.md adds CFG-001 through CFG-007 without changing the original R01–R12 rows. Config-drift gate: PASS; follow-up acceptance awaits user review. Stop here for approval. Phase 02 remains NOT APPROVED.

## Identity-only correction and approval stop (2026-12-26)

Authorized scope: one MCP identity correction plus verification and these two documents. Phase 02 remains NOT APPROVED. No provisioning, database operations, real deployment, commit or push occurred. No tools, schemas, resource registrations or application behavior were changed beyond the advertised name/version. README.md is unchanged. The source header at src/index.ts:2 still describes the inherited Step 08 server; it is a comment outside the approved line change. No test expectation matched the old server name/version; package.json and root package-lock metadata already use the new identity. Earlier raw transcripts are historical evidence and were not rewritten to imply the correction happened earlier.

Step 09 implementation files were already untracked, so an ordinary git diff cannot show this incremental change. This is a before/after diff against the snapshot taken at the start of this approval:

```diff
--- before/src/index.ts
+++ after/src/index.ts
@@ -106,7 +106,7 @@
   settingsKv: KVNamespace,
 ): McpServer {
   const server = new McpServer(
-    { name: "learn-mcp-step-08", version: "0.8.0" },
+    { name: "learn-mcp-step-09", version: "0.9.0" },
     {
       instructions:
         "Stockroom's sales data assistant. Use `describe_schema` to see the " +
```

All commands below ran in the Step 09 folder with WRANGLER_LOG_PATH=.wrangler/logs, WRANGLER_SEND_METRICS=false and TEST_DATABASE_URL='' (database suites disabled). Output combines stdout and stderr, with only ANSI color escapes removed for Markdown readability. The CLI's cf banner was informational; no suggested install or migration was run. Dry-run success validates local bundling, not deployability with the placeholder resources.

```text
$ ./node_modules/.bin/wrangler deploy --dry-run

 ⛅️ wrangler 4.177.0
────────────────────
▲ [WARNING] USE `cf`, THE CLOUDFLARE CLI

  `cf` 1.0 is now Cloudflare's recommended default CLI.
  Use it alongside Wrangler for account and platform resource tasks, and find commands in plain language.
  For Workers, `cf` offers typed configuration and reusable builds.
  
  Global install (`npm install -g cf@latest`) or read-only migration preview (`npx cf migrate --dry-run`).
  Each option requires explicit user approval before running or installing `cf` or changing the project.
  Read the docs at https://developers.cloudflare.com/cf/
  Set WRANGLER_HIDE_BANNER=true to hide the Wrangler banner.



Cloudflare collects anonymous telemetry about your usage of Wrangler. Learn more at https://github.com/cloudflare/workers-sdk/tree/main/packages/wrangler/telemetry.md
Total Upload: 4012.49 KiB / gzip: 713.42 KiB
Your Worker has access to the following bindings:
Binding                                                                       Resource               
env.SETTINGS_KV (PLACEHOLDER_KV_ID_STEP_09)                                   KV Namespace           
env.AUTH_DB (learn-mcp-step-09-auth)                                          D1 Database            
env.HYPERDRIVE (PLACEHOLDER_HYPERDRIVE_ID_STEP_09)                            Hyperdrive Config      
env.ENTERPRISE_HYPERDRIVE (PLACEHOLDER_ENTERPRISE_HYPERDRIVE_ID_STEP_09)      Hyperdrive Config      
env.AI                                                                        AI                     

--dry-run: exiting now.

Cloudflare collects anonymous telemetry about your usage of Wrangler. Learn more at https://github.com/cloudflare/workers-sdk/tree/main/packages/wrangler/telemetry.md

exit: 0
```

```text
$ ./node_modules/.bin/wrangler types

 ⛅️ wrangler 4.177.0
────────────────────
▲ [WARNING] USE `cf`, THE CLOUDFLARE CLI

  `cf` 1.0 is now Cloudflare's recommended default CLI.
  Use it alongside Wrangler for account and platform resource tasks, and find commands in plain language.
  For Workers, `cf` offers typed configuration and reusable builds.
  
  Global install (`npm install -g cf@latest`) or read-only migration preview (`npx cf migrate --dry-run`).
  Each option requires explicit user approval before running or installing `cf` or changing the project.
  Read the docs at https://developers.cloudflare.com/cf/
  Set WRANGLER_HIDE_BANNER=true to hide the Wrangler banner.


Generating project types...

interface __BaseEnv_Env {
	SETTINGS_KV: KVNamespace;
	AUTH_DB: D1Database;
	HYPERDRIVE: Hyperdrive;
	ENTERPRISE_HYPERDRIVE: Hyperdrive;
	AI: Ai;
	BETTER_AUTH_SECRET: string;
	BETTER_AUTH_URL: string;
}
declare namespace Cloudflare {
	interface GlobalProps {
		mainModule: typeof import("./src/index");
	}
	interface Env extends __BaseEnv_Env {}
}
interface Env extends __BaseEnv_Env {}
type StringifyValues<EnvType extends Record<string, unknown>> = {
	[Binding in keyof EnvType]: EnvType[Binding] extends string ? EnvType[Binding] : string;
};
declare namespace NodeJS {
	interface ProcessEnv extends StringifyValues<Pick<Cloudflare.Env, "BETTER_AUTH_SECRET" | "BETTER_AUTH_URL">> {}
}

Generating runtime types...

Runtime types generated.


✨ Types written to worker-configuration.d.ts

📖 Read about runtime types
https://developers.cloudflare.com/workers/languages/typescript/#generate-types
📣 Remember to rerun 'wrangler types' after you change your wrangler.jsonc file.


exit: 0
```

```text
$ npm run typecheck

> learn-mcp-step-09@0.9.0 typecheck
> npm run check:config && wrangler types && tsc


> learn-mcp-step-09@0.9.0 check:config
> node --experimental-strip-types scripts/check-config.mjs

Config parity passed: worker name, entrypoint, date, workers.dev, observability, binding names, resource IDs, secrets and local Hyperdrive settings.

 ⛅️ wrangler 4.177.0
────────────────────
▲ [WARNING] USE `cf`, THE CLOUDFLARE CLI

  `cf` 1.0 is now Cloudflare's recommended default CLI.
  Use it alongside Wrangler for account and platform resource tasks, and find commands in plain language.
  For Workers, `cf` offers typed configuration and reusable builds.
  
  Global install (`npm install -g cf@latest`) or read-only migration preview (`npx cf migrate --dry-run`).
  Each option requires explicit user approval before running or installing `cf` or changing the project.
  Read the docs at https://developers.cloudflare.com/cf/
  Set WRANGLER_HIDE_BANNER=true to hide the Wrangler banner.


Generating project types...

interface __BaseEnv_Env {
	SETTINGS_KV: KVNamespace;
	AUTH_DB: D1Database;
	HYPERDRIVE: Hyperdrive;
	ENTERPRISE_HYPERDRIVE: Hyperdrive;
	AI: Ai;
	BETTER_AUTH_SECRET: string;
	BETTER_AUTH_URL: string;
}
declare namespace Cloudflare {
	interface GlobalProps {
		mainModule: typeof import("./src/index");
	}
	interface Env extends __BaseEnv_Env {}
}
interface Env extends __BaseEnv_Env {}
type StringifyValues<EnvType extends Record<string, unknown>> = {
	[Binding in keyof EnvType]: EnvType[Binding] extends string ? EnvType[Binding] : string;
};
declare namespace NodeJS {
	interface ProcessEnv extends StringifyValues<Pick<Cloudflare.Env, "BETTER_AUTH_SECRET" | "BETTER_AUTH_URL">> {}
}

Generating runtime types...

Runtime types generated.


✨ Types written to worker-configuration.d.ts

📖 Read about runtime types
https://developers.cloudflare.com/workers/languages/typescript/#generate-types
📣 Remember to rerun 'wrangler types' after you change your wrangler.jsonc file.


exit: 0
```

```text
$ ./node_modules/.bin/vitest run

 RUN  v4.1.12 /home/awais/Dev/projects/McP_Hackathon/learn-mcp/step-09-generative-ui-mcp-apps


 Test Files  7 passed | 1 skipped (8)
      Tests  40 passed | 1 skipped (41)
   Start at  19:34:49
   Duration  1.92s (transform 1.20s, setup 0ms, import 6.76s, tests 217ms, environment 2ms)


exit: 0
```

```text
$ node --experimental-strip-types --test test/node/retry-connect.test.ts
✔ test/node/retry-connect.test.ts (173.039519ms)
ℹ tests 1
ℹ suites 0
ℹ pass 1
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 196.464771

exit: 0
```

```text
$ node --experimental-strip-types --test test/node/products.test.ts
✔ test/node/products.test.ts (313.663042ms)
ℹ tests 1
ℹ suites 0
ℹ pass 1
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 325.646784

exit: 0
```

### Scan scope and raw results

Scanned hidden and ignored Step 09 files, including the lockfile and example env files, excluding README.md (as requested), dependencies, generated Wrangler/Cloudflare directories and generated type declarations. The full scan includes HANDOFF.md; matches there quote historical output. The credential-focused scan additionally excluding HANDOFF.md is shown to distinguish current inputs from quoted evidence. No actual .dev.vars or .env file was found; only the two example files exist in this scope. Patterns are an audit aid, not proof against every possible credential format. Scans were captured immediately before adding this evidence to avoid recursively scanning their own transcript.

```text
$ ['rg', '--files', '--hidden', '--no-ignore', '-g', '!node_modules/**', '-g', '!.wrangler/**', '-g', '!.cloudflare/**', '-g', '.dev.vars*', '-g', '.env*', '.']
./.env.test.example
./.dev.vars.example
exit: 0
```

```text
$ ['rg', '-n', '--hidden', '--no-ignore', '-g', '!node_modules/**', '-g', '!.wrangler/**', '-g', '!.cloudflare/**', '-g', '!worker-configuration.d.ts', '-g', '!README.md', '-g', '!HANDOFF.md', '-e', '-----BEGIN .*PRIVATE KEY-----|(?:sk_live_|sk_test_|ghp_|github_pat_)[A-Za-z0-9_]{16,}|eyJ[A-Za-z0-9_-]{15,}\\.[A-Za-z0-9_-]{15,}\\.[A-Za-z0-9_-]{15,}', '.']
exit: 1
```

```text
$ ['rg', '-n', '--hidden', '--no-ignore', '-g', '!node_modules/**', '-g', '!.wrangler/**', '-g', '!.cloudflare/**', '-g', '!worker-configuration.d.ts', '-g', '!README.md', '-g', '!HANDOFF.md', '-e', 'postgres(?:ql)?://[^\\s\\x22\\x27]+|(?:SECRET|TOKEN|PASSWORD|API_KEY)\\s*[:=]\\s*[^\\s,;]+', '.']
./vitest.config.ts:55:          BETTER_AUTH_SECRET: "test-secret-not-used-anywhere-else-0123456789",
./.env.test.example:3:TEST_DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/learn_mcp_step09_test
./wrangler.jsonc:26:      "localConnectionString": "postgresql://placeholder:placeholder@localhost:5432/placeholder"
./wrangler.jsonc:31:      "localConnectionString": "postgresql://placeholder:placeholder@localhost:5432/enterprise_placeholder"
./.dev.vars.example:7:BETTER_AUTH_SECRET=replace-with-output-of-openssl-rand-base64-32
./.dev.vars.example:19:#   postgresql://user:password@host/dbname?sslmode=require
./.dev.vars.example:20:DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
./.dev.vars.example:23:TEST_DATABASE_URL=postgresql://user:password@host/learn_mcp_test?sslmode=require
./.dev.vars.example:26:ENTERPRISE_DATABASE_URL=postgresql://user:password@host/learn_mcp_enterprise?sslmode=require
./.dev.vars.example:34:CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgresql://placeholder:placeholder@localhost:5432/placeholder
./.dev.vars.example:35:CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_ENTERPRISE_HYPERDRIVE=postgresql://placeholder:placeholder@localhost:5432/enterprise_placeholder
./eval/run-eval.ts:64:      "  printf 'WORKERS_AI_API_TOKEN=%s\\n' '<your-token>' >> .env.test",
./test/node/migrate.test.ts:29:      "TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/learn_mcp_test",
./src/auth.ts:44:  BETTER_AUTH_SECRET: string;
exit: 0
```

```text
$ rg -n --hidden --no-ignore -g '!node_modules/**' -g '!.wrangler/**' -g '!.cloudflare/**' -g '!worker-configuration.d.ts' -g '!README.md' -e '-----BEGIN .*PRIVATE KEY-----|(?:sk_live_|sk_test_|ghp_|github_pat_)[A-Za-z0-9_]{16,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}|postgres(?:ql)?://[^\s\x22\x27]+|(?:SECRET|TOKEN|PASSWORD|API_KEY)\s*[:=]\s*[^\s,;]+' .
./.env.test.example:3:TEST_DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/learn_mcp_step09_test
./HANDOFF.md:379:	BETTER_AUTH_SECRET: string;
./HANDOFF.md:466:$ rg -n --hidden --no-ignore -g '!node_modules/**' -g '!.wrangler/**' -g '!.cloudflare/**' -g '!worker-configuration.d.ts' -g '!package-lock.json' -e '-----BEGIN .*PRIVATE KEY-----|(?:sk_live_|sk_test_|ghp_|github_pat_)[A-Za-z0-9_]{16,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}' .
./wrangler.jsonc:26:      "localConnectionString": "postgresql://placeholder:placeholder@localhost:5432/placeholder"
./wrangler.jsonc:31:      "localConnectionString": "postgresql://placeholder:placeholder@localhost:5432/enterprise_placeholder"
./vitest.config.ts:55:          BETTER_AUTH_SECRET: "test-secret-not-used-anywhere-else-0123456789",
./eval/run-eval.ts:64:      "  printf 'WORKERS_AI_API_TOKEN=%s\\n' '<your-token>' >> .env.test",
./src/auth.ts:44:  BETTER_AUTH_SECRET: string;
./.dev.vars.example:7:BETTER_AUTH_SECRET=replace-with-output-of-openssl-rand-base64-32
./.dev.vars.example:19:#   postgresql://user:password@host/dbname?sslmode=require
./.dev.vars.example:20:DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
./.dev.vars.example:23:TEST_DATABASE_URL=postgresql://user:password@host/learn_mcp_test?sslmode=require
./.dev.vars.example:26:ENTERPRISE_DATABASE_URL=postgresql://user:password@host/learn_mcp_enterprise?sslmode=require
./.dev.vars.example:34:CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgresql://placeholder:placeholder@localhost:5432/placeholder
./.dev.vars.example:35:CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_ENTERPRISE_HYPERDRIVE=postgresql://placeholder:placeholder@localhost:5432/enterprise_placeholder
./test/node/migrate.test.ts:29:      "TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/learn_mcp_test",
exit: 0
```

```text
$ rg -n --hidden --no-ignore -g '!node_modules/**' -g '!.wrangler/**' -g '!.cloudflare/**' -g '!worker-configuration.d.ts' -g '!README.md' -e '(?i)step[- _]?08|semantic-search-pgvector|ui://|PLACEHOLDER_.*ID|database_id' .
./wrangler.jsonc:13:      "database_id": "PLACEHOLDER_D1_ID_STEP_09"
./wrangler.jsonc:19:      "id": "PLACEHOLDER_KV_ID_STEP_09"
./wrangler.jsonc:25:      "id": "PLACEHOLDER_HYPERDRIVE_ID_STEP_09",
./wrangler.jsonc:30:      "id": "PLACEHOLDER_ENTERPRISE_HYPERDRIVE_ID_STEP_09",
./HANDOFF.md:58:The inherited Step 08 package.json and pre-remediation Step 09 package.json used exactly:
./HANDOFF.md:254:Step 08 scoped Git proof, run from the repo root:
./HANDOFF.md:257:$ git diff --stat -- step-08-semantic-search-pgvector
./HANDOFF.md:258:$ git status --short -- step-08-semantic-search-pgvector
./HANDOFF.md:261:Both commands exited 0 with empty output: no tracked diff and no staged, unstaged or untracked changes reported for Step 08 (ignored files are outside this check). Phase 02 remains unstarted and unapproved.
./HANDOFF.md:463:Corrected copied Step 08 examples in .dev.vars.example, .env.test.example and inspector-demo's comment. Remaining documentation and migration references describe legitimate inheritance. **Historical application finding (resolved by the identity-only follow-up below):** src/index.ts advertised the previous step identity. It was not changed under the earlier config-only approval; deployment/resource IDs in Wrangler and the adapter are Step 09 placeholders. Do not treat this follow-up as full Step 09 readiness.
./HANDOFF.md:488:./HANDOFF.md:56:The inherited Step 08 package.json and pre-remediation Step 09 package.json used exactly:
./HANDOFF.md:489:./HANDOFF.md:252:Step 08 scoped Git proof, run from the repo root:
./HANDOFF.md:490:./HANDOFF.md:255:$ git diff --stat -- step-08-semantic-search-pgvector
./HANDOFF.md:491:./HANDOFF.md:256:$ git status --short -- step-08-semantic-search-pgvector
./HANDOFF.md:492:./HANDOFF.md:259:Both commands exited 0 with empty output: no tracked diff and no staged, unstaged or untracked changes reported for Step 08 (ignored files are outside this check). Phase 02 remains unstarted and unapproved.
./HANDOFF.md:493:./db/migrations/0011_policy_documents.sql:1:-- Step 08: rename semantic search tables for clarity.
./HANDOFF.md:494:./REQUIREMENTS.md:16:| R04 | Phase 1 discovery plan (derived planning items, not an official document) | Original five-phase plan | Auth, RBAC, tenant routing, PostgreSQL RLS | Retain the original planning item; see overlap rows. | Step 08 source located; regression tests pending | Phases 2, 4 | S09-023, S09-030, S09-064, S09-065; SUB-070, SUB-071, SUB-072, SUB-076 (isolation overlap) |
./HANDOFF.md:495:./REQUIREMENTS.md:17:| R05 | Phase 1 discovery plan (derived planning items, not an official document) | Original five-phase plan | Preserve pgvector retrieval and evaluations | Retain the original planning item; see overlap rows. | Source/tests located; execution pending | Phases 2, 4 | S09-025, S09-030; SUB-018 (inherited Step 08 baseline; retrieval/evals are not separately enumerated in Step 09) |
./HANDOFF.md:501:./REQUIREMENTS.md:59:| S09-035 | Step 09 README.md | Build it with Claude Code: workflow / item 1 | Create Neon branch step-09 from step-08. | Provision only in a later authorized infrastructure phase. | Pending | Phase 02 or later; approval required | — |
./HANDOFF.md:502:./REQUIREMENTS.md:121:| SUB-023 | SUBMITTING.md | 5. Deploy to your own accounts | Use the learner’s Neon project and one branch per step from step 5. | Provision step-09 from step-08 after approval. | Pending | Infrastructure / live verification; approval required | — |
./HANDOFF.md:503:./src/index.ts:2: * Step 08: tenant-scoped semantic search and sales tools on Neon.
./HANDOFF.md:504:./src/index.ts:109:    { name: "learn-mcp-step-08", version: "0.8.0" },
./HANDOFF.md:506:./README.md:69:- [Step 8](../step-08-semantic-search-pgvector/)
./HANDOFF.md:508:./README.md:79:Copy my step-08 code into step-09-generative-ui-mcp-apps/ so I can build on it. Copy only the source and config files: skip README.md (this folder already has the bootcamp's README, which must not change), NOTES.md, node_modules/, .wrangler/, dist/ and .dev.vars. Then rename the Worker in the wrangler config to learn-mcp-step-09 so it deploys alongside my earlier steps instead of replacing them, run npm install, and confirm the project still builds. Then create a Neon branch named step-09 from my step-08 branch and point this step's database settings (the connection string in .dev.vars and as a secret, and Hyperdrive once the server uses it) at the new branch, so my earlier steps keep working while they are graded.
./HANDOFF.md:509:./README.md:148:← [Step 08: Search by Meaning with pgvector: Answers That Cite or Abstain](../step-08-semantic-search-pgvector/) · [Roadmap](../README.md#roadmap) · [Step 10: Skills over MCP](../step-10-skills-over-mcp/) →
./HANDOFF.md:513:### Step 08 scoped Git proof and approval boundary
./HANDOFF.md:516:$ git diff --stat -- step-08-semantic-search-pgvector
./HANDOFF.md:518:$ git diff -- step-08-semantic-search-pgvector
./HANDOFF.md:520:$ git status --short -- step-08-semantic-search-pgvector
./cloudflare.config.ts:15:  d1_databases: { binding: string; database_name: string; database_id: string }[];
./cloudflare.config.ts:31:        bindings.d1({ name: db.database_name, id: db.database_id })])),
./PLAN.md:12:- Serve widgets as `ui://` resources via an MCP server resource.
./PLAN.md:17:- Widget resources must be scoped to the authenticated user's `orgId` as `ui://<orgId>/<widgetName>`.
./db/migrations/0011_policy_documents.sql:1:-- Step 08: rename semantic search tables for clarity.
./scripts/check-config.mjs:17:    { type: "d1", name: db.database_name, id: db.database_id }])),
./src/index.ts:2: * Step 08: tenant-scoped semantic search and sales tools on Neon.
./REQUIREMENTS.md:16:| R04 | Phase 1 discovery plan (derived planning items, not an official document) | Original five-phase plan | Auth, RBAC, tenant routing, PostgreSQL RLS | Retain the original planning item; see overlap rows. | Step 08 source located; regression tests pending | Phases 2, 4 | S09-023, S09-030, S09-064, S09-065; SUB-070, SUB-071, SUB-072, SUB-076 (isolation overlap) |
./REQUIREMENTS.md:17:| R05 | Phase 1 discovery plan (derived planning items, not an official document) | Original five-phase plan | Preserve pgvector retrieval and evaluations | Retain the original planning item; see overlap rows. | Source/tests located; execution pending | Phases 2, 4 | S09-025, S09-030; SUB-018 (inherited Step 08 baseline; retrieval/evals are not separately enumerated in Step 09) |
./REQUIREMENTS.md:32:| S09-008 | Step 09 README.md | What you will learn / Key concepts / Why this step matters | Bundle React widgets as ui:// HTML/JS resources. | Plan separate widget build emitting self-contained HTML. | Pending | Phase 02 or later; approval required | — |
./REQUIREMENTS.md:59:| S09-035 | Step 09 README.md | Build it with Claude Code: workflow / item 1 | Create Neon branch step-09 from step-08. | Provision only in a later authorized infrastructure phase. | Pending | Phase 02 or later; approval required | — |
./REQUIREMENTS.md:66:| S09-042 | Step 09 README.md | Build it with Claude Code: item 3 | Widget build emits self-contained bundles the server can serve as ui:// resources. | After approval, add a production HTML-entry widget build; smoke proof is separate. | Pending | Phase 02 or later; approval required | — |
./REQUIREMENTS.md:121:| SUB-023 | SUBMITTING.md | 5. Deploy to your own accounts | Use the learner’s Neon project and one branch per step from step 5. | Provision step-09 from step-08 after approval. | Pending | Infrastructure / live verification; approval required | — |
./REQUIREMENTS.md:211:| CFG-006 | Approved narrow config follow-up | Item 6 | Scan secrets and Step 08 identifiers. | Pattern scan reviewed; the copied MCP identity was outside the config change and is now resolved by ID-001. | Verified; approval pending | Config follow-up only | — |
./REQUIREMENTS.md:212:| CFG-007 | Approved narrow config follow-up | Item 7 | Update requirements/handoff and show Step 08 scoped diff/status; stop for approval. | Raw outputs in HANDOFF.md; Step 08 diff/status empty; Phase 02 remains unapproved. | Verified; approval pending | Config follow-up only | — |
exit: 0
```

### Explanation of every remaining hit

- `.env.test.example:3`: uppercase USER/PASSWORD/HOST placeholders for a disposable test database.
- `.dev.vars.example:7`: instruction to replace a dummy auth secret. Lines 19, 20, 23 and 26: generic user/password/host example URLs (19 is a comment). Lines 34 and 35: localhost placeholder overrides for the two Hyperdrive bindings.
- `wrangler.jsonc:26,31`: localhost connection placeholders, not provisioned databases. Resource IDs at lines 13, 19, 25 and 30 are explicitly Step 09 placeholders. The D1 name is already learn-mcp-step-09-auth, as shown by dry-run.
- `vitest.config.ts:55`: fixed local test-only auth secret, labelled as such. `test/node/migrate.test.ts:29`: a localhost disposable-test connection in an error-message expectation; that database test was not run.
- `eval/run-eval.ts:64`: printed setup instructions containing `<your-token>`, not a token. `src/auth.ts:44`: a TypeScript string type declaration, not a secret assignment.
- `src/index.ts:2`: inherited descriptive header comment; retained to honor the single-line application-source scope. `db/migrations/0011_policy_documents.sql:1`: historical migration provenance, retained without changing schema or migration behavior.
- `PLAN.md:12,17`: generic proposed ui:// resource scheme and a proposed tenant-scoped template. No concrete Step 08 widget URI exists; this planning text is not an implemented resource or approved Phase 02 work.
- `cloudflare.config.ts:15,31` and `scripts/check-config.mjs:17`: generic database_id field type, adapter mapping and parity-check mapping; these obtain IDs from canonical Wrangler configuration, not copied infrastructure IDs.
- `REQUIREMENTS.md` R04/R05: original inherited-source traceability, intentionally preserved. S09-035 and SUB-023: future branch ancestry requirements, still gated on approval. S09-008 and S09-042: generic planned ui:// resources. CFG-006/CFG-007: previous audit requirements and previous-step Git evidence, not live identities.
- All `HANDOFF.md` hits: historical prose, quoted scans/diffs/commands, generated type names or the current audit description. Old identity values in earlier raw transcripts remain historical evidence, not current configuration. Quoted README matches belong to the previous audit; this scan did not read README.md. This new section also necessarily quotes the old value in the requested diff.
- The preliminary broader `"id"` scan additionally matched evals/retrieval.json document, question and product fixture IDs. These are synthetic retrieval fixture keys, not Cloudflare resource IDs; no fixture was changed.

### Previous-step Git evidence

```text
$ git diff -- step-08-semantic-search-pgvector
(empty)
exit: 0
$ git diff --cached -- step-08-semantic-search-pgvector
(empty)
exit: 0
$ git status --short -- step-08-semantic-search-pgvector
(empty)
exit: 0
```

These checks cover tracked and untracked Git state; they do not claim to audit ignored files in the previous step. The only intentional changed files during this follow-up are src/index.ts, HANDOFF.md and REQUIREMENTS.md. Runtime types/logs were regenerated by the requested commands. Stop for user acceptance of this narrow correction; Phase 02 and provisioning remain unapproved.

## Review findings (2026-12-29, read-only review)

Result: all six tools use the same server-side auth path (token, live membership check, allowed(), tenant transaction). No identity comes from widgets or arguments.

Gaps to fix later:
- No complete forged company/user/role argument matrix for the six tools.
- No wrong-company-token test and no live membership-role-change test for these tools.
- No cross-company tests for open_order_form, lookup_customers, lookup_products.
- list_orders and get_sales_summary strip unknown fields; make their input schemas strict like the other four.
- Widget artifacts are near budget (about 466 KB of 500 KB raw, about 132 KB of 145 KB gzip).

Not verified: database execution, RLS, concurrency, OAuth integration, real Claude/ChatGPT rendering, browser CSP behavior.

Next steps, in order:
1. Create learn_mcp_step09_test (separate confirmation).
2. Apply migration 0012 to step-09-test only (separate confirmation).
3. Run DB, RLS and concurrency tests.
4. Close the test gaps above.
5. Deploy resources and test in a real client.
