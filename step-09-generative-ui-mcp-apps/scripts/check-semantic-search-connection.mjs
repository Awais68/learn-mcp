// Read-only integration check for the configured Neon/Hyperdrive connection.
// It deliberately does not load .dev.vars; pass the URL explicitly.
import assert from "node:assert/strict";
import pg from "pg";

const {
  SEMANTIC_SEARCH_CHECK_DATABASE_URL: connectionString,
  SEMANTIC_SEARCH_CHECK_TENANT_ID: orgId,
  SEMANTIC_SEARCH_CHECK_FOREIGN_TENANT_ID: foreignTenantId,
  SEMANTIC_SEARCH_CHECK_DOCUMENT_ID: documentId,
} = process.env;

for (const [name, value] of Object.entries({
  SEMANTIC_SEARCH_CHECK_DATABASE_URL: connectionString,
  SEMANTIC_SEARCH_CHECK_TENANT_ID: orgId,
  SEMANTIC_SEARCH_CHECK_FOREIGN_TENANT_ID: foreignTenantId,
  SEMANTIC_SEARCH_CHECK_DOCUMENT_ID: documentId,
})) {
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name} must be explicitly set to run this check.`);
  }
}

assert.notEqual(orgId, foreignTenantId, "The two tenant ids must differ.");

const client = new pg.Client({ connectionString });
client.on("error", (error) => {
  console.error("Semantic search connection error", { code: error.code });
});

async function inReadOnlyConnectorTransaction(configureTenant, check) {
  await client.query("BEGIN READ ONLY");
  try {
    await client.query("SET LOCAL ROLE stockroom_connector");
    if (configureTenant !== null) {
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [
        configureTenant,
      ]);
    }
    const result = await check();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

try {
  await client.connect();

  // Exercise pgvector's cosine-distance operator using 1,024-dimensional
  // vectors, with the app role active and without touching application data.
  const unitVector = `[${[1, ...Array(1023).fill(0)].join(",")}]`;
  const vectorCheck = await inReadOnlyConnectorTransaction(orgId, () =>
    client.query(
      "SELECT $1::vector <=> $1::vector AS cosine_distance",
      [unitVector],
    ),
  );
  assert.equal(Number(vectorCheck.rows[0]?.cosine_distance), 0);

  // The supplied document must exist for the stated tenant. Query by document
  // id alone so the outcome depends on forced RLS, not an app-side tenant filter.
  const ownTenant = await inReadOnlyConnectorTransaction(orgId, () =>
    client.query(
      "SELECT org_id FROM public.policy_documents WHERE document_id = $1",
      [documentId],
    ),
  );
  assert.ok(
    ownTenant.rows.length > 0,
    "The selected tenant must see its seeded document; provide a valid tenant/document pair.",
  );
  assert.ok(ownTenant.rows.every((row) => row.org_id === orgId));
  const ownChunks = await inReadOnlyConnectorTransaction(orgId, () =>
    client.query(
      "SELECT org_id FROM public.policy_passages WHERE document_id = $1",
      [documentId],
    ),
  );
  assert.ok(
    ownChunks.rows.length > 0,
    "The selected tenant must see at least one chunk for its seeded document.",
  );
  assert.ok(ownChunks.rows.every((row) => row.org_id === orgId));

  // No tenant context must expose no documents.
  const missingTenant = await inReadOnlyConnectorTransaction(null, () =>
    Promise.all([
      client.query(
        "SELECT org_id FROM public.policy_documents WHERE document_id = $1",
        [documentId],
      ),
      client.query(
        "SELECT org_id FROM public.policy_passages WHERE document_id = $1",
        [documentId],
      ),
    ]),
  );
  assert.equal(missingTenant[0].rows.length, 0);
  assert.equal(missingTenant[1].rows.length, 0);

  // A different tenant must not see the selected tenant's document. The
  // document id predicate intentionally omits org_id for this RLS check.
  const wrongTenant = await inReadOnlyConnectorTransaction(
    foreignTenantId,
    () =>
      Promise.all([
        client.query(
          "SELECT org_id FROM public.policy_documents WHERE document_id = $1",
          [documentId],
        ),
        client.query(
          "SELECT org_id FROM public.policy_passages WHERE document_id = $1",
          [documentId],
        ),
      ]),
  );
  assert.equal(wrongTenant[0].rows.length, 0);
  assert.equal(wrongTenant[1].rows.length, 0);

  // set_config(..., true) is transaction-local and must be gone after commit.
  const contextAfterCommit = await client.query(
    "SELECT current_setting('app.tenant_id', true) AS org_id",
  );
  assert.ok(
    contextAfterCommit.rows[0]?.org_id === "" ||
      contextAfterCommit.rows[0]?.org_id == null,
    "Tenant context unexpectedly survived its transaction.",
  );

  console.log(
    "Semantic search connection check passed: pgvector cosine query, transaction-local tenant context, and missing/wrong tenant isolation.",
  );
} finally {
  await client.end();
}
