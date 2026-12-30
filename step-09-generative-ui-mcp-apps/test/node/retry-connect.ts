/** Retries only transient socket failures during test database connection setup. */
export async function connectWithRetry(connect: () => Promise<unknown>, options: {
  retries?: number; delayMs?: number; sleep?: (ms: number) => Promise<void>;
} = {}): Promise<void> {
  const retries = options.retries ?? 2;
  const delayMs = options.delayMs ?? 1_000;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; ; attempt++) {
    try { await connect(); return; }
    catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code) : "";
      if (!(["ETIMEDOUT", "ENETUNREACH"] as string[]).includes(code) || attempt >= retries) throw error;
      await sleep(Math.min(2_000, delayMs * (attempt + 1)));
    }
  }
}
