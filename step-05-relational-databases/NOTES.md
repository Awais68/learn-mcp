Step 05 notes - Relational databases (Neon Postgres) on top of Better Auth
Live /mcp URL: https://learn-mcp-step-05.asnexatechnologies.workers.dev/mcp

Project defence video link: TODO (add the link)

Worker: learn-mcp-step-05, deployed 2026-12-13 (version 90f2b06d-d185-4d0f-9e7e-a1298ef0422e).
Config lives in cloudflare.config.ts (typed cf config, Wrangler removed,
Cloudflare Vite plugin). Bindings: D1 AUTH_DB (learn-mcp-step-05-auth, Better
Auth tables only). Secrets: BETTER_AUTH_SECRET, BETTER_AUTH_URL, DATABASE_URL.
There is no KV binding any more: the step-04 note, prompt and resource features
were replaced by the sales tools.

What this step adds
Step 04 gave every request an identity: a user and a company. Step 05 keeps that
and moves the business data into Postgres (Neon), modelled step by step from a
flat sales table to third normal form.

Migration	What it does
db/migrations/0001_staging_flat_sales.sql	One flat staging table of sales rows
db/migrations/0002_1nf_order_lines.sql	First normal form: one row per order line
db/migrations/0003_2nf_customers_products.sql	Second normal form: customers and products split out
db/migrations/0004_3nf_companies_sales.sql	Third normal form: companies own their sales
db/migrations/0005_demo_company_seed.sql	Demo company and seed data
Code: src/db/ (client, schema, validation, comparisons, questions),
src/tools/sales.ts (the MCP tools), scripts/migrate.ts (migration runner:
applies each file once, checksums it, refuses out-of-order files) and
scripts/seed-my-company.ts.

Neon project branches: step-05 (deployed) and step-05-dev (child of
step-05, for local work).

How company isolation works
Auth is unchanged from step 04 (Better Auth organizations, OAuth through
/api/auth). Every query takes the caller's company id from the verified token,
never from tool arguments, so one company cannot read another's sales.
test/isolation.test.ts checks that company B sees none of company A's revenue
or anomalies, and that a colleague in the same company sees the same data.

Tests
50 tests in 6 files run in workerd (npm test), plus 1 Node test for the
migration runner (test/node/migrate.test.ts). The note, prompt and resource
tests from step 04 are gone with those features, so the count is lower than
step 04's 90. Tests need a local Postgres at TEST_DATABASE_URL (see
.dev.vars.test).

Run it
text
cd step-05-relational-databases
cp .dev.vars.example .dev.vars   # fill in the three values
npm install
npm run typecheck && npm test
npm run dev                      # cf dev, http://localhost:8787
curl -i http://localhost:8787/mcp   # 401 + WWW-Authenticate
Deploy
Apply the Postgres migrations to the Neon step-05 branch with scripts/migrate.ts.

npx cf auth login

Put the three secrets in a temporary mode-600 file (DATABASE_URL,
BETTER_AUTH_URL, BETTER_AUTH_SECRET), then
npm run deploy -- --secrets-file <file> and delete the file.
BETTER_AUTH_URL is https://learn-mcp-step-05.asnexatechnologies.workers.dev.

npx cf auth logout

D1 auth migrations were already applied remotely (`cf d1 migrations list
4352691f-bb82-4528-8a56-c5bca7be5f78 returned []`).

Verified on 2026-12-13
curl -i .../mcp returns 401 with
WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp", scope="mcp".

/.well-known/oauth-protected-resource/mcp returns resource = the step-05
/mcp URL and authorization_servers = .../api/auth.

Connected as a custom connector in Claude and in ChatGPT: sign-in and consent
worked and the sales tools ran from both.