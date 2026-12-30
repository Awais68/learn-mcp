import { readFileSync, existsSync } from "node:fs";
import pg from "pg";
import { RequestDatabase } from "../src/db/client.ts";
import { addPolicyDocument } from "../src/tools/ingest.ts";
const fixture = JSON.parse(readFileSync(new URL("../evals/retrieval.json", import.meta.url), "utf8"));

function load(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1].startsWith("#") || process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
load(".env.test"); load(".dev.vars");
const dryRun = !process.argv.includes("--confirm") || process.argv.includes("--dry-run");
const orgId = process.env.EMBED_ORG_ID;
const databaseUrl = process.env.DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = process.env.WORKERS_AI_API_TOKEN;

// Loud error if token is missing
if (!apiToken) {
  console.error("WORKERS_AI_API_TOKEN is not set. Set it in .env.test or .dev.vars to embed documents via Workers AI.");
  process.exitCode = 1;
  process.exit(1);
}
if (!orgId || !databaseUrl) {
  console.error("Set EMBED_ORG_ID and DATABASE_URL (or TEST_DATABASE_URL) in .env.test or .dev.vars."); process.exit(1);
}
const client = new pg.Client({ connectionString: databaseUrl });
async function embedCompany() {
  await client.connect();
  await client.query("BEGIN");
  await client.query("SET LOCAL ROLE stockroom_connector");
  await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
  const company = await client.query("SELECT name FROM public.companies WHERE org_id = $1", [orgId]);
  if (!company.rowCount) {
    // Refuse before reading or sending anything for a company that is not
    // visible to this tenant context. The org id is not printed.
    console.error("EMBED_ORG_ID does not match any company in this database. Nothing was sent.");
    process.exitCode = 1;
    return;
  }
  // The company name and the product count go out first, so a run is
  // recognisable in the log before a single embedding leaves the machine.
  const totals = await client.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE p.description_embedding IS NULL)::int AS pending
       FROM public.products p WHERE p.org_id = $1`, [orgId]);
  const { rows } = await client.query(
    `SELECT p.product_id, p.name, c.name AS category, p.list_price::text AS price
       FROM public.products p LEFT JOIN public.categories c
         ON c.org_id = p.org_id AND c.category_id = p.category_id
      WHERE p.org_id = $1 AND p.description_embedding IS NULL
      ORDER BY p.product_id`, [orgId]);
  const { total, pending } = totals.rows[0];
  console.log(`${dryRun ? "Dry run" : "Confirmed"}: ${company.rows[0].name} — ${total} products, ${pending} without an embedding.`);
  await client.query("COMMIT");
  const tenant = process.env.EMBED_POLICY_TENANT ?? (orgId === "org_demo_stockroom" ? "north" : orgId === "org_demo_southstar" ? "south" : undefined);
  const policies = fixture.documents.filter(d => d.tenant === tenant);
  console.log(`Policies selected: ${policies.map(d => d.id).join(", ") || "none"}`);
  if (dryRun) {
    console.log("Dry run: no embedding was sent. Re-run with --confirm to embed these products.");
    return;
  }
  if (rows.length === 0) {
    console.log("Every product already has an embedding; nothing to send.");
  }
  if (!accountId) {
    console.error("Set CLOUDFLARE_ACCOUNT_ID in .env.test or .dev.vars.");
    process.exitCode = 1;
    return;
  }
  for (const row of rows) {
    const text = `Product ${row.name}. Category ${row.category ?? "unspecified"}. List price ${row.price}.`;
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/baai/bge-m3`, {
      method: "POST", headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: [text] }),
    });
    if (!response.ok) throw new Error(`Workers AI returned HTTP ${response.status}.`);
    const payload = await response.json();
    const vector = payload?.result?.data?.[0];
    if (!Array.isArray(vector) || vector.length !== 1024 || !vector.every(Number.isFinite)) throw new Error("Workers AI returned an invalid 1024-dimension embedding.");
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE stockroom_connector");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
    await client.query(
      `UPDATE public.products SET description_embedding = $3::vector,
              description_embedding_model_id = '@cf/baai/bge-m3'
        WHERE org_id = $1 AND product_id = $2 AND description_embedding IS NULL`,
      [orgId, row.product_id, `[${vector.join(",")}]`]);
    await client.query("COMMIT");
  }
  const db = new RequestDatabase(databaseUrl);
  const ai = {run: async (_model, {text}) => {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/baai/bge-m3`, {method:"POST",headers:{Authorization:`Bearer ${apiToken}`,"Content-Type":"application/json"},body:JSON.stringify({text})});
    if (!response.ok) throw new Error(`Workers AI HTTP ${response.status}`);
    return (await response.json()).result;
  }};
  try {
    for (const doc of policies) {
      const result = await addPolicyDocument(db, ai, {orgId,userId:"dev-seed",role:"admin",requestId:"dev-embed",tier:"shared",databaseBindingName:"HYPERDRIVE"}, {documentId:doc.id,title:doc.id,source:"evals/retrieval.json",content:doc.text});
      console.log(`Policy ${doc.id}: ${result.chunkCount} passages embedded`);
    }
    console.log(`Completed: ${rows.length} products embedded; ${policies.length} policies indexed.`);
  } finally { await db.close(); }
}

try {
  await embedCompany();
} catch {
  console.error("Product embedding failed. Check credentials, permissions, connectivity, and the Workers AI response; sensitive details were withheld.");
  process.exitCode = 1;
} finally { await client.end().catch(() => {}); }