import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

import { loadEnvFile } from "./env.ts";

loadEnvFile(".dev.vars");

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
let hasDisposableTestDatabase = false;
if (testDatabaseUrl) {
  try {
    hasDisposableTestDatabase = new URL(testDatabaseUrl).pathname.replace(/^\//, "").endsWith("_test");
  } catch {
    hasDisposableTestDatabase = false;
  }
}

if (!hasDisposableTestDatabase) {
  console.log("Skipped 4 Postgres-dependent Node test files: TEST_DATABASE_URL is missing or its database name does not end in _test.");
  process.exit(0);
}

const testFiles = readdirSync("test/node")
  .filter((file) => file.endsWith(".test.ts"))
  .map((file) => `test/node/${file}`);
const result = spawnSync(
  process.execPath,
  ["--experimental-strip-types", "--test", ...testFiles],
  { stdio: "inherit" },
);
process.exit(result.status ?? 1);
