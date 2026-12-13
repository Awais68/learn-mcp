import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

import { loadEnvFile } from "./scripts/env.ts";

// The test database is a disposable local Postgres (or a Neon `_test`
// branch). Loading it here, in Node, makes the URL available both to the
// global setup and to the Worker's `DATABASE_URL` binding below.
loadEnvFile(".dev.vars.test");
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl === undefined || testDatabaseUrl.trim() === "") {
  throw new Error(
    "TEST_DATABASE_URL is not set. Create .dev.vars.test (git-ignored) with " +
      "a disposable Postgres URL whose database name ends in _test, for " +
      "example TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/learn_mcp_test",
  );
}

// The D1 migrations are read here, in Node, and handed to the tests as a
// binding. A test then applies them to the local D1 database with
// `applyD1Migrations` before it touches auth, because Better Auth expects its
// tables to exist.
const migrations = await readD1Migrations({ migrationsDir: "migrations" });

// Runs the tests inside workerd, the same runtime Cloudflare deploys to,
// using the Worker's cloudflare.config.ts settings.
export default defineConfig({
  test: {
    globalSetup: ["test/global-setup.ts"],
    testTimeout: 60_000,
    // Migration-runner tests use Node's test runner and a throwaway database;
    // `npm test` runs them after Vitest.
    exclude: ["**/node_modules/**", "**/.git/**", "test/node/**"],
  },
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
          // The Worker sees the test database, never the dev one. The
          // separate name makes that impossible to confuse.
          DATABASE_URL: testDatabaseUrl,
          TEST_DATABASE_URL: testDatabaseUrl,
          // Local stand-ins for the deployed Worker's secrets. The real
          // values come from `wrangler secret put`; these never leave the
          // test runtime.
          BETTER_AUTH_SECRET: "test-secret-not-used-anywhere-else-0123456789",
          BETTER_AUTH_URL: "https://example.com",
        },
        hyperdrives: {
          HYPERDRIVE: testDatabaseUrl,
        },
      },
    }),
  ],
});
