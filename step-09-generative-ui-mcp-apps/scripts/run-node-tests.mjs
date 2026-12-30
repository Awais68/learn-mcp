import { assertTestDatabase } from './test-database-guard.ts';
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

import { loadEnvFile } from "./env.ts";

loadEnvFile(".env.test");

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const hasDisposableTestDatabase = assertTestDatabase(testDatabaseUrl, process.env.DATABASE_URL);

const nonDatabase = ['retry-connect.test.ts', 'products.test.ts'];
if (!hasDisposableTestDatabase) console.log('Database tests NOT VERIFIED: no guarded local step-09-test target configured.');
// The inherited migration test creates additional databases; outside this MVP.
const testFiles = readdirSync('test/node')
  .filter(file => hasDisposableTestDatabase ? file.endsWith('.test.ts') && file !== 'migrate.test.ts' : nonDatabase.includes(file))
  .map(file => `test/node/${file}`);
const result = spawnSync(
  process.execPath,
  ["--experimental-strip-types", "--test", ...testFiles],
  { stdio: "inherit" },
);
process.exit(result.status ?? 1);
