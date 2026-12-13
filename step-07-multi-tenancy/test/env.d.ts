/**
 * A binding that exists only while the tests run.
 *
 * `vitest.config.ts` reads the D1 migration files in Node and passes them in
 * as `TEST_MIGRATIONS`; a test then applies them to the local D1 database
 * with `applyD1Migrations`. The deployed Worker has no such binding — there,
 * migrations are applied by Wrangler.
 *
 * It is added to `Cloudflare.Env` — what `cloudflare:test` hands the tests —
 * and not to the Worker's own `Env`, so production code cannot reach for a
 * binding that will not be there.
 */

declare namespace Cloudflare {
  interface Env {
    TEST_MIGRATIONS: import("@cloudflare/vitest-plugin").D1Migration[];
    /** The disposable Postgres database the sales-tool tests seed. */
    TEST_DATABASE_URL: string;
  }
}
