import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Runs the tests inside workerd, the same runtime Cloudflare deploys to,
// rather than in Node. Reading wrangler.jsonc keeps one source of truth for
// the Worker's name, entry point and compatibility date.
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
    }),
  ],
});
