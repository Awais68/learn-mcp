import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { EMBEDDING_MODEL_ID, embedTexts, type WorkersAI } from "../embeddings.ts";
import type { RequestDatabase } from "../db/client.ts";
import type { Caller } from "../tenant.ts";

export const findProductsInput = z.object({
  question: z.string().trim().min(3).max(2_000).describe("Describe the product you need from the signed-in company's catalog."),
});
export const FIND_PRODUCTS_THRESHOLD = 0.50;
export const findProductsOutput = z.object({
  abstained: z.boolean(), reason: z.string().optional(),
  results: z.array(z.object({ orgId: z.string(), productId: z.string(), name: z.string(), category: z.string().nullable(), listPrice: z.string(), score: z.number() })).max(3),
});

export async function findProducts(db: RequestDatabase, ai: WorkersAI, caller: Caller, raw: unknown, threshold = FIND_PRODUCTS_THRESHOLD) {
  const { question } = findProductsInput.parse(raw);
  const [vector] = await embedTexts(ai, [question]);
  if (!vector) throw new Error("The query embedding was not returned.");
  const found = await db.forTenant(caller.orgId, async (tx) => {
    const result = await tx.query<{ org_id: string; product_id: string; name: string; category: string | null; list_price: string; score: number }>(
      `SELECT p.org_id, p.product_id, p.name, c.name AS category, p.list_price::text AS list_price,
              (1 - (p.description_embedding <=> $1::vector))::float8 AS score
         FROM public.products p LEFT JOIN public.categories c
           ON c.org_id = p.org_id AND c.category_id = p.category_id
        WHERE p.org_id = $2 AND p.description_embedding IS NOT NULL
          AND p.description_embedding_model_id = $3
        ORDER BY p.description_embedding <=> $1::vector LIMIT 3`,
      [`[${vector.join(",")}]`, caller.orgId, EMBEDDING_MODEL_ID]);
    return result.rows;
  });
  const results = found.filter((row) => Number.isFinite(row.score) && row.score >= threshold)
    .map((row) => ({ orgId: row.org_id, productId: row.product_id, name: row.name, category: row.category, listPrice: row.list_price, score: Number(row.score) }));
  return results.length ? { abstained: false, results } : { abstained: true,
    reason: found.length ? `No product met the minimum cosine similarity of ${FIND_PRODUCTS_THRESHOLD}.` : "No embedded products are available for this company.", results: [] };
}

export function registerFindProductsTool(server: McpServer, db: RequestDatabase, ai: WorkersAI, caller: Caller): void {
  server.registerTool("find_products", {
    title: "Find products by meaning",
    description: "Finds up to three products in the signed-in company's catalog by a natural-language need. The company comes from the verified connection. Cite the product ID and name for every recommended match. If the tool abstains, say that no sufficiently close catalog match was found; do not guess.",
    inputSchema: findProductsInput, outputSchema: findProductsOutput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, productsHandler(db, ai, caller));
}

export function productsHandler(db: RequestDatabase, ai: WorkersAI, caller: Caller) {
  return async (input: unknown) => {
    try {
      const output = findProductsOutput.parse(await findProducts(db, ai, caller, input));
      return { content: [{ type: "text" as const, text: output.abstained ? `No product match: ${output.reason}` : output.results.map(row => `${row.name} [${row.productId}] · ${row.category ?? "Uncategorized"} · ${row.listPrice}`).join("\n") }], structuredContent: output };
    } catch (error) { return { isError: true, content: [{ type: "text" as const, text: error instanceof Error ? error.message : "Product search failed." }] }; }
  };
}
