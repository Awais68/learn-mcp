/**
 * Resets the test database once per `npm test` run.
 *
 * The database is local and disposable. The guard is the important part: it
 * refuses to touch anything whose name does not end in `_test`, and it
 * refuses to use `DATABASE_URL` even if someone points both at the same
 * place by mistake. A test run can therefore never erase the dev branch.
 */
import pg from "pg";
import { assertTestDatabase } from "../scripts/test-database-guard.ts";

import { runMigrations } from "../scripts/migrate.ts";
import { databaseName, databaseUrl, loadEnvFile } from "../scripts/env.ts";

export default async function setup(): Promise<void> {
  loadEnvFile(".env.test");

  assertTestDatabase(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL);
  const rawUrl = process.env.TEST_DATABASE_URL;
  if (rawUrl === undefined || rawUrl.trim() === "") {
    throw new Error("TEST_DATABASE_URL is missing or empty. Set it in .env.test in the project root.");
  }
  if (rawUrl.includes("<")) {
    throw new Error("TEST_DATABASE_URL contains '<'. Replace the placeholder with a valid test database URL.");
  }
  if (rawUrl.includes("sslrootcert=system")) {
    throw new Error('TEST_DATABASE_URL contains "sslrootcert=system". Remove it for Node; psql accepts it, but the Node pg driver treats it as a file path.');
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error("TEST_DATABASE_URL is not a valid URL (value hidden). Check its format in .env.test.");
  }
  if (!parsedUrl.hostname) {
    throw new Error("TEST_DATABASE_URL has an empty host. Add a database host in .env.test.");
  }

  const url = databaseUrl("TEST_DATABASE_URL");
  const name = databaseName(url);

  if (name !== "step-09-test" && name !== "learn_mcp_step09_test") {
    throw new Error(
      `Refusing to reset "${name}": expected step-09-test or learn_mcp_step09_test.`,
    );
  }

  const devUrl = process.env.DATABASE_URL;
  if (devUrl !== undefined && devUrl === url) {
    throw new Error(
      "TEST_DATABASE_URL must not be the same as DATABASE_URL. Point tests at a disposable database.",
    );
  }

  const client = new pg.Client({
    connectionString: url,
    connectionTimeoutMillis: 15_000,
  });
  client.on("error", (error: Error & { code?: string }) => {
    console.error("Test database connection error", { code: error.code });
  });
  try {
    await client.connect();
    const identity = await client.query<{ database: string }>(
      "SELECT current_database() AS database",
    );
    if (identity.rows[0]?.database !== name) {
      throw new Error("Refusing reset: connected database does not match the test target.");
    }
    // Reset to the owner role in case a previous killed run left a pooled
    // connection with SET ROLE stockroom_connector still active.
    await client.query("RESET ROLE");

    await client.query(`
      DROP SCHEMA IF EXISTS staging CASCADE;
      DROP SCHEMA IF EXISTS public CASCADE;
      CREATE SCHEMA public;
    `);

    await runMigrations(client, "db/migrations", (message) =>
      console.log(message),
    );

    // The connector role must exist so RLS tests can SET LOCAL ROLE to it.
    // On Neon this role is pre-created; in a local Postgres it may not exist.
    const { rows } = await client.query(
      "SELECT 1 FROM pg_roles WHERE rolname = 'stockroom_connector'",
    );
    if (rows.length === 0) {
      await client.query(
        "CREATE ROLE stockroom_connector NOBYPASSRLS NOLOGIN",
      );
      console.log("created stockroom_connector role for RLS tests");
    }

    // Schemas are recreated every test run, so grants must be re-applied.
    await client.query(`
      GRANT USAGE ON SCHEMA public  TO stockroom_connector;
      GRANT USAGE ON SCHEMA staging TO stockroom_connector;
      GRANT SELECT, INSERT, UPDATE, DELETE
        ON ALL TABLES IN SCHEMA public  TO stockroom_connector;
      GRANT SELECT, INSERT, UPDATE, DELETE
        ON ALL TABLES IN SCHEMA staging TO stockroom_connector;
    `);

    // The owner role must be allowed to SET ROLE to the connector.
    await client.query(
      "GRANT stockroom_connector TO current_user",
    ).catch(() => {});

    console.log(`test database ready: ${name}`);
  } finally {
    await client.end().catch(() => {});
  }
}
