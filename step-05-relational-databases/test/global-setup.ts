/**
 * Resets the test database once per `npm test` run.
 *
 * The database is local and disposable. The guard is the important part: it
 * refuses to touch anything whose name does not end in `_test`, and it
 * refuses to use `DATABASE_URL` even if someone points both at the same
 * place by mistake. A test run can therefore never erase the dev branch.
 */
import pg from "pg";

import { runMigrations } from "../scripts/migrate.ts";
import { databaseName, databaseUrl, loadEnvFile } from "../scripts/env.ts";

export default async function setup(): Promise<void> {
  loadEnvFile(".dev.vars.test");

  const url = databaseUrl("TEST_DATABASE_URL");
  const name = databaseName(url);

  if (!name.endsWith("_test")) {
    throw new Error(
      `Refusing to reset "${name}": the test database name must end in _test.`,
    );
  }

  const devUrl = process.env.DATABASE_URL;
  if (devUrl !== undefined && devUrl === url) {
    throw new Error(
      "TEST_DATABASE_URL must not be the same as DATABASE_URL. Point tests at a disposable database.",
    );
  }

  const client = new pg.Client({ connectionString: url });
  client.on("error", (error: Error & { code?: string }) => {
    console.error("Test database connection error", { code: error.code });
  });
  await client.connect();

  try {
    await client.query(`
      DROP SCHEMA IF EXISTS staging CASCADE;
      DROP SCHEMA IF EXISTS public CASCADE;
      CREATE SCHEMA public;
    `);

    await runMigrations(client, "db/migrations", (message) =>
      console.log(message),
    );
    console.log(`test database ready: ${name}`);
  } finally {
    await client.end();
  }
}
