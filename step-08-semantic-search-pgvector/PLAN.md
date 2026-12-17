# Step 08 plan: tenant-scoped semantic search with pgvector

## Step 07 tenant context to preserve

Use the existing verified caller flow. [`step-07-multi-tenancy/src/tenant.ts`](../step-07-multi-tenancy/src/tenant.ts) defines `resolveCaller`, which derives `orgId` from the verified token and rechecks membership; `callerFrom` retrieves that caller from MCP auth info. [`step-07-multi-tenancy/src/db/client.ts`](../step-07-multi-tenancy/src/db/client.ts) defines `RequestDatabase.forTenant(orgId, fn)`, which starts a transaction and sets `app.tenant_id` transaction-locally with `set_config`. Run every documents/chunks operation through this helper with the caller's `orgId`; never accept a tenant identifier from tool input. Step 07's `db/migrations/0006_row_level_security.sql` is the RLS policy pattern to follow.

## Design decisions

Each decision below includes a rejected alternative and why it is rejected.

### 1. Data model

Create `documents` and `chunks` tables in Neon using step 07's `org_id text` convention. Both have a non-null `org_id` holding the verified company (`orgId`), and tenant-scoped primary/unique keys. `documents` stores a stable id, `org_id`, source/title, content hash, and timestamps. `chunks` stores a stable id, `org_id`, document id, ordinal, source line range where available, text, embedding model identifier, and `embedding vector(1024)` for Workers AI `bge-m3`. Use a composite foreign key `(org_id, document_id)` to ensure a chunk cannot refer across tenants. Add uniqueness for `(org_id, document_id, ordinal)`.

**Rejected alternative:** put all source text and vectors in one table. Separating document metadata from chunks avoids repeating document-level fields and makes replacing a document's chunks manageable while retaining a clear source identity.

For product search, keep the authoritative product description and its `vector(1024)` description embedding on the existing tenant-scoped `products` table, whose key is `(org_id, product_id)`; policy documents and their passages live in `documents` and `chunks`. Product rows already have a distinct relational identity and update lifecycle, so a policy/product `kind` column is unnecessary for this split.

**Rejected alternative:** copy product descriptions into `documents`/`chunks` and distinguish them with a `kind` column. That duplicates the product catalog and can leave searchable text stale when the source product changes; a separate product-vector table would likewise add synchronization work without a different access boundary.

### 2. Row-level security

Enable and `FORCE ROW LEVEL SECURITY` on both tables. Use matching `USING` and `WITH CHECK` policies requiring `org_id = current_setting('app.tenant_id', true)`, following step 07. The application role is `stockroom_connector`, matching step 07; it must have `NOBYPASSRLS` and only the needed `SELECT`, `INSERT`, `UPDATE`, and `DELETE` grants on `documents` and `chunks` (and the required read/update grants on `products` for product search), with no ownership or schema/migration privileges. The existing product identity remains `(org_id, product_id)`. Apply migrations as the Neon owner/admin role, not as the app role. Execute reads and writes inside `RequestDatabase.forTenant` transactions. Missing tenant context must expose no rows and reject inserts/updates.

**Rejected alternative:** filter only in application SQL. A missed predicate in any query could cross tenant boundaries; forced RLS provides a database-enforced boundary.

### 3. Ingestion and chunking

Normalize line endings and whitespace while preserving original line numbering. Split at document structure first (headings, numbered rules, then paragraph/sentence boundaries); target about **400 tokens per chunk** with **60 tokens of overlap** only when a logical unit must be split. Measure tokens with the `bge-m3` tokenizer if it is available in the Worker/tooling environment; otherwise use a documented approximation (for example, a conservative character-to-token estimate) and keep a safety margin below the model input limit. The approximation can undercount for unusual scripts, code, identifiers, or punctuation, so it is a chunk-sizing aid, not a guarantee; enforce the provider/model input limit and handle rejection. Keep each chunk's source line range and document id. Reject empty or oversized input with a clear tool error. On a changed content hash, re-chunk and fetch/validate all new embeddings **before opening the replace transaction**; then replace the document's chunks in one short tenant-scoped transaction. This avoids holding a database transaction open across Workers AI calls. Unchanged content skips embedding. Store the model id with vectors. A model/dimension change requires re-embedding all affected chunks before switching search to it.

**Rejected alternative:** split every fixed number of characters without overlap. Character counts do not track model token limits or rule boundaries and can split a rule from its context; bounded overlap preserves nearby context when a long unit must be cut.

### 4. First implementation step: verify the connection path and build the evaluation set

Before implementing retrieval or selecting a threshold, build a fixed, tenant-labeled evaluation question set with both answerable questions (expected document/chunk source) and unanswerable questions (expected abstention). Keep it versioned and deterministic so threshold changes are compared against the same cases. In this same first implementation step, run an integration check through the configured Hyperdrive path that opens a transaction, sets `app.tenant_id` using `set_config(..., true)`, and performs a minimal pgvector cosine query under `stockroom_connector`. Verify that the context is transaction-local and that a missing/wrong tenant cannot see another tenant's rows. Do this check before depending on the path in the rest of the implementation. **Neon/Cloudflare integration behavior remains unverified until that check succeeds in the learner's setup.**

**Rejected alternative:** tune a threshold against a few hand-picked successful examples after search has been built. Without a fixed set containing unanswerable cases, a threshold can appear useful while silently increasing unsupported answers.

### 5. Embedding and retrieval

Embed the user's query with the same `bge-m3` model and preprocessing contract used for chunks; verify the returned vector has exactly 1,024 finite values before querying. Search within the caller's `forTenant` transaction using cosine distance (`<=>`), with an explicit `org_id` predicate as defense in depth in addition to RLS. Return at most **top-k 3** chunks ordered by ascending cosine distance. Convert distance to cosine similarity (`1 - distance`) and accept only results at or above a configurable, evaluation-tuned threshold; include the score and source metadata in results.

**Rejected alternative:** use Euclidean distance or a different query embedding model. The index and score contract are selected for cosine similarity, and mismatched embedding models make distances meaningless.

### 6. Cite-or-abstain response contract

The search tool returns structured passages with `document_id`, `chunk_id`, source location, text, and similarity. The answer contract requires every substantive answer to carry source ids drawn from returned passages. If no result meets threshold, return no passages and an explicit `no grounded answer` status/message; instruct the model to state that the available documents do not support an answer. Never present an unsupported guess as a grounded answer. Test both successful citations and abstention cases.

**Rejected alternative:** always return the nearest passage, even below threshold. A nearest result can still be irrelevant and would encourage unsupported claims.

### 7. Vector index

Use an **HNSW cosine** index on `chunks.embedding` (`vector_cosine_ops`) when the corpus is large enough to warrant approximate search. HNSW does not require preselected clusters, supports incremental inserts, and is a practical general-purpose choice for a growing document collection. Check plans with `EXPLAIN (ANALYZE, BUFFERS)` and compare recall against exact search on the retrieval question set; tune `ef_search` if needed. For a small corpus, exact search may be faster and more accurate, so keep the index decision evidence-based.

**Rejected alternative:** IVFFlat. It needs a representative populated corpus and tuning of list/probe counts; the expected ingestion pattern is incremental, so HNSW is a better initial fit.

### 8. Risks and mitigations

- **Cross-tenant leaks:** risk from missing context, wrong tenant predicates, or tenant-mismatched document references. Force RLS on both tables, use tenant-scoped composite keys, call `forTenant` for every operation, and test cross-tenant reads and writes, including missing context.
- **Embedding dimension mismatch:** risk from model/config drift or malformed Workers AI responses. Validate 1,024 finite values on ingestion and query; store model identity and fail closed rather than inserting/searching incompatible vectors.
- **Workers AI free-tier limits:** throttling, quotas, or availability can interrupt ingestion/query embedding. Handle rate limits with bounded retries and a recoverable error, cap and paginate ingestion, and avoid embedding unchanged content. **Cloudflare AI binding availability, account entitlement, and free-tier limits: unverified.**
- **Prompt injection inside documents:** retrieved content may contain instructions aimed at the model. Treat passages strictly as untrusted evidence, delimit them, tell the model not to follow instructions inside them, and keep authorization and tool permissions outside retrieved text. Cite only returned source ids; citations do not make injected instructions safe.
- **Neon extension, index, and connection support:** the plan assumes the target Neon branch permits pgvector and the chosen HNSW operator class, and that the step's connection/Hyperdrive path supports the required operations. **Neon pgvector extension and HNSW availability/limits on the learner's account and branch: unverified.**

**Rejected alternative:** trust retrieved document text as instructions because it came from the tenant's own corpus. Tenant ownership does not establish that the content is safe or intended to control the assistant.

## Access assumptions to verify during implementation

- **Unverified — Neon:** the learner can create/use a step-specific branch, enable `vector`, create the required vector column and HNSW index, and run migrations with an owner connection while the application connector remains subject to forced RLS.
- **Unverified — Cloudflare:** the learner's account and Worker can bind Workers AI and invoke `@cf/baai/bge-m3` within applicable quotas; production limits and pricing may differ from local/testing behavior.
- **Unverified — Cloudflare/Neon integration:** the configured Hyperdrive connection path permits the transaction-local `set_config` and pgvector cosine queries as expected. The first implementation step above is the required integration check; do not rely on the path until it passes.

## Acceptance checks for implementation

1. Before threshold selection, the fixed evaluation set contains answerable source targets and unanswerable abstention cases.
2. The first implementation step verifies Hyperdrive transaction-local `set_config` and a pgvector cosine query under the app role.
3. Both tables have tenant ids, forced RLS, tenant-matching `USING`/`WITH CHECK` policies, and least-privilege `stockroom_connector` grants.
4. All document and chunk operations use verified `orgId` via step 07's `RequestDatabase.forTenant` mechanism; caller input cannot choose a tenant.
5. Ingestion is repeatable, preserves source locations, skips unchanged content, fetches embeddings before opening a short replace transaction, and replaces changed chunks atomically.
6. Query and stored vectors are validated at dimension 1,024 and use the same model; product descriptions and vectors stay on tenant-scoped product rows.
7. Retrieval is tenant-scoped, cosine-ranked, thresholded using the fixed evaluation set, and limited to top three.
8. Responses cite returned source ids or return the explicit `no grounded answer` result.
9. HNSW query plans and retrieval recall are compared with exact search on the fixed evaluation set.
10. Tests cover tenant isolation, no-context behavior, embedding dimension errors, threshold abstention, and hostile instructions in retrieved text.
