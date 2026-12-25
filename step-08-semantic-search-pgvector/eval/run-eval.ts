import { readFileSync, writeFileSync } from "node:fs";
import { URL } from "node:url";
import { randomUUID } from "node:crypto";
import { loadEnvFile } from "../scripts/env.ts";
import { EMBEDDING_MODEL_ID, EMBEDDING_DIMENSIONS, type WorkersAI } from "../src/embeddings.ts";
import { RequestDatabase } from "../src/db/client.ts";
import { addPolicyDocument } from "../src/tools/ingest.ts";
import { SEARCH_KNOWLEDGE_THRESHOLD, knowledgeHandler, searchKnowledge } from "../src/tools/search-knowledge.ts";
import { FIND_PRODUCTS_THRESHOLD, productsHandler, findProducts } from "../src/tools/find-products.ts";

loadEnvFile(".env.test");
loadEnvFile(".dev.vars");
type Document = { id: string; tenant: string; text: string };
type Product = { id: string; tenant: string; name: string; category: string; description: string };
type Question = { tenant: string; question: string; expected: string | null; kind: string; tool: string; line_start?: number; line_end?: number };
const fixture = JSON.parse(readFileSync(new URL("../evals/retrieval.json", import.meta.url), "utf8")) as {
  documents: Document[]; products: Product[]; questions: Question[];
  thresholds: { recallAtK: number; abstainRate: number; crossTenantResults: number };
};
const mode = process.env.EMBEDDINGS ?? "test";
if (mode !== "test" && mode !== "live") throw new Error("EMBEDDINGS must be test or live.");
const live = mode === "live";
console.log(JSON.stringify({ mode, thresholds: { policy: SEARCH_KNOWLEDGE_THRESHOLD, products: FIND_PRODUCTS_THRESHOLD }, gates: fixture.thresholds }));
const apiStatuses: Record<string, number> = {};
let embeddingCalls = 0;

// Keep the paraphrase cases independent of literal keywords in their source.
const stopWords = new Set("a an and are as at be by can during for from how i in is it keep keeps may of on the this to what which who with".split(" "));
function contentWords(text: string) {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(word => word.length > 2 && !stopWords.has(word));
}
for (const q of fixture.questions.filter(q => q.kind === "paraphrase")) {
  const product = fixture.products.find(p => p.id === q.expected && p.tenant === q.tenant);
  if (!product) throw new Error("Missing paraphrase source in the eval fixture.");
  const words = new Set(contentWords(`${product.name} ${product.category} ${product.description}`));
  if (contentWords(q.question).some(word => words.has(word))) throw new Error("Paraphrase repeats a source keyword.");
}

// Fixed synonym groups keep CI independent of Workers AI. Only text enters the embedder.
function fakeEmbedding(text: string): number[] {
  const topics = [
    /price|buyer|markdown|discount|purchaser|opened|return|reverse|invoice|bill|payment/i,
    /warehouse within|depart|frozen|\bice\b|thermal|cold|chilled|subzero|refrigerant|icy|perishables/i,
    /steel|hardware|pipe|metal|plumbing|coupler/i,
    /cardamom|spice|aromatic|fragrant|seed/i,
  ];
  const vec = Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (const [i, pattern] of topics.entries()) if (pattern.test(text)) vec[i] = 1;
  if (!vec.includes(1)) vec[topics.length] = 1;
  return vec;
}
// A 401 from Workers AI is almost always a token without the Workers AI
// permission, and Cloudflare's own body ("Authentication error", code 10000)
// says nothing actionable. Turn it into the fix instead of a bare HTTP status.
function workersAiError(status: number, body: unknown): Error {
  const errors = (body as { errors?: { code?: number; message?: string }[] } | undefined)?.errors;
  const first = errors?.[0];
  if (status === 401 || first?.code === 10000) {
    return new Error(
      "Workers AI authentication failed: HTTP 401, Cloudflare error code 10000 (Authentication error). " +
      "WORKERS_AI_API_TOKEN in .env.test or .dev.vars is missing, expired, or has no Workers AI permission. " +
      "Create a token at https://dash.cloudflare.com/profile/api-tokens using the \"Workers AI\" template " +
      "(Account - Workers AI - Edit), then set it in a fresh terminal with:\n" +
      "  printf 'WORKERS_AI_API_TOKEN=%s\\n' '<your-token>' >> .env.test",
    );
  }
  return new Error(`Workers AI returned HTTP ${status}${first ? ` (code ${first.code}: ${first.message})` : "."}`);
}

async function liveEmbedding(text: string): Promise<number[]> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.WORKERS_AI_API_TOKEN;
  if (!accountId || !token) throw new Error("Live eval requires CLOUDFLARE_ACCOUNT_ID and WORKERS_AI_API_TOKEN in .env.test or .dev.vars.");
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${EMBEDDING_MODEL_ID}`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ text: [text] }),
  });
  apiStatuses[response.status] = (apiStatuses[response.status] ?? 0) + 1;
  const body = await response.json().catch(() => undefined) as { result?: { data?: number[][] } };
  if (!response.ok) {
    const error = workersAiError(response.status, body);
    console.error(error.message);
    throw error;
  }
  const vector = body.result?.data?.[0];
  if (!vector || vector.length !== EMBEDDING_DIMENSIONS || !vector.every(Number.isFinite)) throw new Error("Workers AI returned an invalid embedding.");
  return vector;
}

const ai: WorkersAI = { run: async (model, { text }) => {
  embeddingCalls++;
  if (embeddingCalls === 1) console.log(`EMBEDDER actual=${live ? "Workers AI REST " + model : "eval/run-eval.ts fakeEmbedding (synonym)"}`);
  return { data: live ? await Promise.all(text.map(liveEmbedding)) : text.map(fakeEmbedding) };
} };

async function run() {
  const url = process.env.TEST_DATABASE_URL?.trim() ?? "";
  const owner = new RequestDatabase(url, false);
  const reader = new RequestDatabase(url);
  const runId = randomUUID();
  const id = (local: string) => runId + "_" + local;
  const createdOrgs: string[] = [];
  const chunks = new Map<string, { org: string; doc: string }>();
  const products = new Map<string, string>();
  const caller = (tenant: string) => ({
    orgId: id(tenant), userId: "retrieval-eval", role: "admin", requestId: runId,
    tier: "shared", databaseBindingName: "HYPERDRIVE",
  } as const);
  try {
    try {
      await owner.query("SELECT 1");
    } catch {
      console.error("FAILED: test database unavailable; no eval result.");
      process.exitCode = 1;
      return;
    }
    await owner.query("RESET ROLE");
    for (const tenant of new Set(fixture.questions.map(q => q.tenant))) {
      await owner.query("INSERT INTO public.companies (org_id, name) VALUES ($1,$1)", [id(tenant)]);
      createdOrgs.push(id(tenant));
    }
    for (const doc of fixture.documents) {
      await addPolicyDocument(owner, ai, caller(doc.tenant), {
        documentId: id(doc.id), title: doc.id, source: doc.id, content: doc.text,
      });
      const { rows } = await owner.query("SELECT chunk_id FROM public.policy_passages WHERE org_id=$1 AND document_id=$2", [id(doc.tenant), id(doc.id)]);
      for (const row of rows) chunks.set(row.chunk_id, { org: id(doc.tenant), doc: id(doc.id) });
    }
    for (const product of fixture.products) {
      const org = id(product.tenant);
      const embedding = live ? await liveEmbedding(product.description) : fakeEmbedding(product.description);
      await owner.query("INSERT INTO public.categories (org_id,category_id,name) VALUES ($1,$2,$2) ON CONFLICT DO NOTHING", [org,product.category]);
      await owner.query(`INSERT INTO public.products (org_id,product_id,name,category_id,list_price,description_embedding,description_embedding_model_id)
        VALUES ($1,$2,$3,$4,1,$5::vector,$6)`, [org,id(product.id),product.name,product.category,JSON.stringify(embedding),EMBEDDING_MODEL_ID]);
      products.set(id(product.id), org);
    }
    const diagnostics: unknown[] = [];
    let hits = 0, answerable = 0, abstentions = 0, offTopic = 0, leaks = 0;
    let paraphraseHits = 0, paraphrases = 0;
    for (const q of fixture.questions) {
      const ctx = caller(q.tenant);
      const expected = q.expected && id(q.expected);
      const callsBeforeQuery = embeddingCalls;
      let hit = false, foreign = 0;
      let abstained: boolean;
      if (q.tool === "find_products") {
        const result = await productsHandler(reader, ai, ctx)({ question: q.question });
        if (!result.structuredContent) throw new Error("Product handler failed: " + JSON.stringify(result.content));
        const output = result.structuredContent;
        abstained = output.abstained;
        for (const row of output.results) {
          if (row.orgId !== ctx.orgId || products.get(row.productId) !== ctx.orgId) foreign++;
          if (row.productId === expected) hit = true;
        }
      } else {
        const result = await knowledgeHandler(reader, ai, ctx)({ question: q.question });
        if (!result.structuredContent) throw new Error("Knowledge handler failed: " + JSON.stringify(result.content));
        const output = result.structuredContent;
        abstained = output.abstained;
        for (const row of output.results) {
          const source = chunks.get(row.chunkId);
          if (row.orgId !== ctx.orgId || source?.org !== ctx.orgId || source.doc !== row.documentId) foreign++;
          if (row.documentId === expected && row.line_start === q.line_start && row.line_end === q.line_end) hit = true;
        }
      }
      // Catch a handler silently replacing the injected embedder (for example
      // with a hash vector) even when aggregate recall would still pass.
      if (embeddingCalls <= callsBeforeQuery) throw new Error(`${q.tool} bypassed the configured ${mode} embedder.`);
      if (process.env.EVAL_DIAGNOSTICS) {
        const raw = q.tool === "find_products" ? await findProducts(reader, ai, ctx, {question:q.question}, -1) : await searchKnowledge(reader, ai, ctx, {question:q.question}, -1);
        diagnostics.push({ ...q, hit, top3: raw.results.map(r => ({id: ("productId" in r ? r.productId : r.documentId).replace(runId + "_", ""), score:r.score, foreign:r.orgId !== ctx.orgId, line_start: "line_start" in r ? r.line_start : undefined, line_end: "line_end" in r ? r.line_end : undefined})) });
      }
      leaks += foreign;
      if (q.kind === "out-of-scope") {
        offTopic++;
        if (abstained && !foreign) abstentions++;
      } else if (q.kind !== "foreign") {
        answerable++;
        if (hit && !foreign) hits++;
        if (q.kind === "paraphrase") {
          paraphrases++;
          if (hit && !foreign) paraphraseHits++;
        }
      }
    }
    if (process.env.EVAL_DIAGNOSTICS) {
      writeFileSync(process.env.EVAL_DIAGNOSTICS, JSON.stringify(diagnostics,null,2));
      console.log("Diagnostics saved: " + process.env.EVAL_DIAGNOSTICS);
    }
    console.log(`Recall@3: ${hits}/${answerable}; paraphrases: ${paraphraseHits}/${paraphrases}; abstentions: ${abstentions}/${offTopic}; cross-tenant leaks: ${leaks}`);
    if (hits / answerable < fixture.thresholds.recallAtK || paraphraseHits / paraphrases < 0.75 || abstentions / offTopic < fixture.thresholds.abstainRate || leaks > fixture.thresholds.crossTenantResults) process.exitCode = 1;
  } finally {
    console.log(JSON.stringify({ mode, embeddingCalls, apiStatuses }));
    try {
      if (createdOrgs.length) {
        await owner.query("BEGIN");
        for (const table of ["policy_documents", "policy_passages", "products", "categories", "companies"]) {
          await owner.query(`DELETE FROM public.${table} WHERE org_id = ANY($1::text[])`, [createdOrgs]);
        }
        await owner.query("COMMIT");
      }
    } finally {
      await Promise.all([owner.close(), reader.close()]);
    }
  }
}
run().catch((error) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : "Unknown evaluation error");
  console.error("Retrieval evaluation failed. Check the test database, fixture and embedding configuration.");
  process.exitCode = 1;
});
