/** A real TCP smoke test against the disposable test database. */
import assert from "node:assert/strict";
import test from "node:test";

import pg from "pg";

import { databaseUrl, loadEnvFile } from "../../scripts/env.ts";
import { connectWithRetry } from "./retry-connect.ts";

loadEnvFile(".dev.vars");

test("connects to the test database and runs SELECT 1", async () => {
  const client = new pg.Client({ connectionString: databaseUrl("TEST_DATABASE_URL") });
  // pg emits socket errors asynchronously too; every client must have a listener.
  client.on("error", (error: Error & { code?: string }) => {
    console.error("Test database connection error", { code: error.code });
  });

  try {
    await connectWithRetry(() => client.connect());
    const result = await client.query<{ value: number }>("SELECT 1 AS value");
    assert.equal(result.rows[0]?.value, 1);
  } finally {
    await client.end();
  }
});
