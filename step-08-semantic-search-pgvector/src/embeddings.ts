import { z } from "zod";

export const EMBEDDING_MODEL_ID = "@cf/baai/bge-m3";
export const EMBEDDING_DIMENSIONS = 1024;

export interface WorkersAI {
  run(model: string, input: { text: string[] }): Promise<unknown>;
}

export class DailyAllowanceError extends Error {
  constructor() {
    super("Workers AI's daily free allowance has been reached. Try again after the allowance resets or enable paid usage.");
    this.name = "DailyAllowanceError";
  }
}

const responseSchema = z.object({
  shape: z.tuple([z.number().int().positive(), z.number().int().positive()]).optional(),
  data: z.array(z.array(z.number().finite())),
});

function isAllowanceLimit(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /daily.*(free|allowance|limit)|free.*(daily|allowance|limit)|quota.*(exceed|limit)/i.test(text);
}

function isTransient(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /429|5\d\d|timeout|temporar|network|overload|rate.?limit/i.test(text);
}

export async function embedTexts(
  ai: WorkersAI,
  texts: string[],
  options: { batchSize?: number; maxRetries?: number; baseDelayMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<number[][]> {
  const batchSize = options.batchSize ?? 32;
  const maxRetries = options.maxRetries ?? 3;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new RangeError("batchSize must be positive.");
  const embeddings: number[][] = [];
  for (let offset = 0; offset < texts.length; offset += batchSize) {
    const batch = texts.slice(offset, offset + batchSize);
    let result: unknown;
    for (let attempt = 0; ; attempt++) {
      try {
        result = await ai.run(EMBEDDING_MODEL_ID, { text: batch });
        break;
      } catch (error) {
        if (isAllowanceLimit(error)) throw new DailyAllowanceError();
        if (!isTransient(error) || attempt >= maxRetries) throw error;
        await sleep((options.baseDelayMs ?? 100) * 2 ** attempt);
      }
    }
    const parsed = responseSchema.parse(result);
    if (parsed.data.length !== batch.length || parsed.data.some((vector) => vector.length !== EMBEDDING_DIMENSIONS)) {
      throw new Error(`Workers AI returned an invalid embedding batch; expected ${batch.length} vectors of ${EMBEDDING_DIMENSIONS} dimensions.`);
    }
    embeddings.push(...parsed.data);
  }
  return embeddings;
}
