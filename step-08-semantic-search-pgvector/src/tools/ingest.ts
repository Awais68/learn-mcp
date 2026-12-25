import { createHash } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { chunkText } from "../chunking.ts";
import { EMBEDDING_MODEL_ID, embedTexts, type WorkersAI } from "../embeddings.ts";
import type { RequestDatabase } from "../db/client.ts";
import { adminOnlyMessage, isAdmin } from "../roles.ts";
import type { Caller } from "../tenant.ts";

export const ingestDocumentInput = z.object({
  documentId: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(500),
  source: z.string().trim().min(1).max(2000),
  content: z.string().min(1).max(200_000),
});

export async function addPolicyDocument(  db: RequestDatabase,
  ai: WorkersAI,
  caller: Caller,
  input: z.infer<typeof ingestDocumentInput>,
): Promise<{ documentId: string; chunkCount: number }> {
  if (!isAdmin(caller)) throw new Error(adminOnlyMessage(caller, "adding company documents"));
  const chunks = chunkText(input.content);
  if (chunks.length === 0) throw new Error("The document contains no text to index.");

  // AI calls can be slow or rate-limited. Complete them before starting the
  // short replacement transaction.
  const vectors = await embedTexts(ai, chunks.map((chunk) => chunk.content));
  const contentHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input.content));
  const hash = Array.from(new Uint8Array(contentHash), (byte) => byte.toString(16).padStart(2, "0")).join("");

  await db.forTenant(caller.orgId, async (tx) => {
    await tx.query(
      `INSERT INTO public.policy_documents (org_id, document_id, title, source, content_hash)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (org_id, document_id) DO UPDATE SET
         title = EXCLUDED.title, source = EXCLUDED.source,
         content_hash = EXCLUDED.content_hash, updated_at = now()`,
      [caller.orgId, input.documentId, input.title, input.source, hash],
    );
    await tx.query("DELETE FROM public.policy_passages WHERE org_id = $1 AND document_id = $2", [caller.orgId, input.documentId]);
    for (let index = 0; index < chunks.length; index++) {
      const chunk = chunks[index]!;
      await tx.query(
        `INSERT INTO public.policy_passages
           (org_id, chunk_id, document_id, ordinal, line_start, line_end, content, embedding, embedding_model_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::vector, $9)`,
        [caller.orgId, createHash("sha256").update(JSON.stringify([input.documentId, index, hash])).digest("hex"), input.documentId, chunk.ordinal, chunk.lineStart, chunk.lineEnd,
          chunk.content, `[${vectors[index]!.join(",")}]`, EMBEDDING_MODEL_ID],
      );
    }
  });
  return { documentId: input.documentId, chunkCount: chunks.length };
}

export function registerAddPolicyDocumentTool(server: McpServer, db: RequestDatabase, ai: WorkersAI, caller: Caller): void {
  server.registerTool(
    "add_policy_document",
    {
      title: "Add or replace a policy document",
      description: "Indexes a policy or reference document for semantic search in your signed-in company. Owners and admins only. Reusing a document ID replaces its existing passages. The company is taken from your verified connection.",
      inputSchema: ingestDocumentInput,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (input) => {
      try {
        const result = await addPolicyDocument(db, ai, caller, input);
        return { content: [{ type: "text", text: `Indexed ${result.chunkCount} passages for document ${result.documentId}.` }], structuredContent: result };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "Document indexing failed." }] };
      }
    },
  );
}
