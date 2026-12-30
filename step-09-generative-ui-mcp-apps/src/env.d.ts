/**
 * Additional application environment types. Wrangler generates the base Env
 * from wrangler.jsonc, including auth names declared in secrets.required.
 * Values live in .dev.vars locally or deployed secrets, never in the config.
 */

interface __BaseEnv_Env {
  AI: import("./embeddings.ts").WorkersAI;
  /**
   * Neon Postgres connection string for the business database. Used for
   * migrations (via the owner role) and as a local dev fallback. In
   * production the Worker reads through Hyperdrive instead.
   */
  DATABASE_URL?: string;
  /** Local direct URL for the dedicated enterprise database only. */
  ENTERPRISE_DATABASE_URL?: string;
}
