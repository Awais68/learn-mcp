import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// The D1 migrations are read here, in Node, and handed to the tests as a
// binding. A test then applies them to the local D1 database with
// `applyD1Migrations` before it touches auth, because Better Auth expects its
// tables to exist.
const migrations = await readD1Migrations({ migrationsDir: "migrations" });

// Runs the tests inside workerd, the same runtime Cloudflare deploys to,
// rather than in Node. Reading wrangler.jsonc keeps one source of truth for
// the Worker's name, entry point and compatibility date.
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
          // Local stand-ins for the deployed Worker's secrets. The real
          // values come from `wrangler secret put`; these never leave the
          // test runtime.
          BETTER_AUTH_SECRET: "test-secret-not-used-anywhere-else-0123456789",
          BETTER_AUTH_URL: "https://example.com",
        },
      },
    }),
  ],
});
