/**
 * The parts of the Worker's environment that `wrangler types` cannot see.
 *
 * `worker-configuration.d.ts` is generated from cloudflare.config.ts, and
 * secrets are deliberately not in that file: they are set with
 * `wrangler secret put` in production and in `.dev.vars` locally (see
 * `.dev.vars.example`). Declaring them here keeps `Env` honest without
 * putting a secret anywhere near the repo.
 *
 * `__BaseEnv_Env` is the interface Wrangler generates and that both `Env` and
 * `Cloudflare.Env` extend, so adding to it reaches the Worker and the tests
 * from one place.
 */

interface __BaseEnv_Env {
  AI: import("./embeddings.ts").WorkersAI;
  /** Signs sessions and tokens. `openssl rand -base64 32` is a fine source. */
  BETTER_AUTH_SECRET: string;
  /**
   * The Worker's own public origin, with no trailing slash — for example
   * `https://learn-mcp-step-08.<your-subdomain>.workers.dev`. Better Auth
   * builds its issuer, redirect and discovery URLs from this, so a wrong
   * value breaks sign-in in a way that looks like a client bug.
   */
  BETTER_AUTH_URL: string;
  /**
   * Neon Postgres connection string for the business database. Used for
   * migrations (via the owner role) and as a local dev fallback. In
   * production the Worker reads through Hyperdrive instead.
   */
  DATABASE_URL?: string;
  /** Local direct URL for the dedicated enterprise database only. */
  ENTERPRISE_DATABASE_URL?: string;
}
