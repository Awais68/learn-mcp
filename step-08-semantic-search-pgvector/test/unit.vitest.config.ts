import { defineConfig } from "vitest/config";

// Isolated unit suite: it intentionally does not load local credential files
// or the integration setup, which needs a disposable test database.
export default defineConfig({
  test: {
    include: ["test/semantic-search.test.ts", "test/semantic-search-extra.test.ts"],
    environment: "node",
    testTimeout: 10_000,
  },
});
