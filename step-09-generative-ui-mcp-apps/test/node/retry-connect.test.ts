import assert from "node:assert/strict";
import test from "node:test";
import { connectWithRetry } from "./retry-connect.ts";

test("connection retry is limited to two ETIMEDOUT or ENETUNREACH retries", async () => {
  let attempts = 0;
  const waits: number[] = [];
  await connectWithRetry(async () => {
    attempts++;
    if (attempts < 3) throw Object.assign(new Error("transient"), { code: attempts === 1 ? "ETIMEDOUT" : "ENETUNREACH" });
  }, { sleep: async (ms) => { waits.push(ms); } });
  assert.equal(attempts, 3);
  assert.deepEqual(waits, [1_000, 2_000]);
});

test("SQL errors are not retried", async () => {
  let attempts = 0;
  await assert.rejects(connectWithRetry(async () => {
    attempts++;
    throw Object.assign(new Error("query failed"), { code: "23505" });
  }, { sleep: async () => {} }), /query failed/);
  assert.equal(attempts, 1);
});
