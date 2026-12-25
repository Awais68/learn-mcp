import { describe, expect, it, vi } from "vitest";

import { chunkText } from "../src/chunking.ts";
import { DailyAllowanceError, embedTexts, EMBEDDING_DIMENSIONS } from "../src/embeddings.ts";
import { addPolicyDocument, ingestDocumentInput } from "../src/tools/ingest.ts";

const vector = () => Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0.25);

describe("document chunking", () => {
  it("returns no chunks for empty text", () => expect(chunkText("")).toEqual([]));
  it("splits a very long line into bounded chunks", () => {
    const chunks = chunkText("a".repeat(1000), { maxTokens: 10 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((chunk) => chunk.content).join("")).toBe("a".repeat(1000));
    expect(chunks.every((chunk) => Array.from(chunk.content).length <= 30)).toBe(true);
  });
  it("never splits surrogate pairs and tracks source lines", () => {
    const chunks = chunkText(`first\n${"😀".repeat(40)}`, { maxTokens: 10 });
    expect(chunks.map((chunk) => chunk.content).join("")).toContain("😀");
    expect(chunks.every((chunk) => !chunk.content.includes("\uFFFD"))).toBe(true);
    expect(chunks.some((chunk) => chunk.lineStart === 2 && chunk.lineEnd === 2)).toBe(true);
  });
});

describe("Workers AI embeddings", () => {
  it("rejects vectors with the wrong dimension", async () => {
    const ai = { run: vi.fn().mockResolvedValue({ data: [[1, 2]] }) };
    await expect(embedTexts(ai, ["text"])).rejects.toThrow(/1024/);
  });
  it("sends texts in bounded batches and preserves result order", async () => {
    const ai = { run: vi.fn(async (_model: string, input: { text: string[] }) => ({ data: input.text.map(() => vector()) })) };
    const result = await embedTexts(ai, ["one", "two", "three"], { batchSize: 2 });
    expect(ai.run).toHaveBeenCalledTimes(2);
    expect(ai.run.mock.calls.map((call) => call[1].text)).toEqual([["one", "two"], ["three"]]);
    expect(result).toHaveLength(3);
  });
  it("retries transient errors with exponential backoff", async () => {
    const ai = { run: vi.fn().mockRejectedValueOnce(new Error("503 temporarily unavailable")).mockResolvedValue({ data: [vector()] }) };
    const sleep = vi.fn().mockResolvedValue(undefined);
    await expect(embedTexts(ai, ["text"], { sleep, baseDelayMs: 10 })).resolves.toHaveLength(1);
    expect(sleep).toHaveBeenCalledWith(10);
    expect(ai.run).toHaveBeenCalledTimes(2);
  });
  it("turns daily allowance errors into a typed recoverable error", async () => {
    const ai = { run: vi.fn().mockRejectedValue(new Error("Daily free allowance exceeded")) };
    await expect(embedTexts(ai, ["text"])).rejects.toBeInstanceOf(DailyAllowanceError);
  });
});

describe("document ingestion", () => {
  const caller = { userId: "u1", orgId: "org1", role: "admin", requestId: "r1", tier: "shared", databaseBindingName: "HYPERDRIVE" } as const;
  const input = ingestDocumentInput.parse({ documentId: "returns", title: "Returns", source: "policy.md", content: "Refunds are allowed." });

  it("replaces chunks inside one tenant transaction after embedding", async () => {
    const statements: string[] = [];
    let transactionOpen = false;
    const tx = { query: vi.fn(async (sql: string) => { statements.push(sql); return { rows: [] }; }) };
    const db = { forTenant: vi.fn(async (org: string, fn: (db: typeof tx) => Promise<unknown>) => {
      expect(org).toBe("org1");
      transactionOpen = true;
      try { return await fn(tx); } finally { transactionOpen = false; }
    }) };
    const ai = { run: vi.fn(async () => { expect(transactionOpen).toBe(false); return { data: [vector()] }; }) };
    await expect(addPolicyDocument(db as never, ai, caller, input)).resolves.toEqual({ documentId: "returns", chunkCount: 1 });
    expect(statements[0]).toContain("ON CONFLICT (org_id, document_id) DO UPDATE");
    expect(statements[1]).toContain("DELETE FROM public.policy_passages");
    expect(statements[2]).toContain("embedding_model_id");
    expect(db.forTenant).toHaveBeenCalledTimes(1);
  });

  it("denies non-admins before embedding or database access", async () => {
    const ai = { run: vi.fn() };
    const db = { forTenant: vi.fn() };
    await expect(addPolicyDocument(db as never, ai, { ...caller, role: "member" }, input)).rejects.toThrow(/admin/);
    expect(ai.run).not.toHaveBeenCalled();
    expect(db.forTenant).not.toHaveBeenCalled();
  });
});
