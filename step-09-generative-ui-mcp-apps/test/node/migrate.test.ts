import { assertTestDatabase } from '../../scripts/test-database-guard.ts';
/**
 * The migration runner, in Node.
 *
 * These tests use a throwaway database and throwaway migration files, so they
 * never touch the Workers test database or the real migrations. They check the
 * promises the runner makes: apply once, refuse a changed applied file, and
 * refuse a late lower-numbered file.
 *
 * Run with `npm run test:scripts`. If the database user cannot create
 * databases (some hosted Postgres plans), the test skips with a clear reason.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import pg from "pg";

import { readMigrations, runMigrations } from "../../scripts/migrate.ts";
import { loadEnvFile } from "../../scripts/env.ts";
import { connectWithRetry } from "./retry-connect.ts";

loadEnvFile(".dev.vars");
assertTestDatabase(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL);
const baseUrl = process.env.TEST_DATABASE_URL;
if (baseUrl === undefined || baseUrl.trim() === "") {
  throw new Error(
    "TEST_DATABASE_URL is not set. Add it to .dev.vars, for example " +
      "TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/learn_mcp_test",
  );
}

function withDatabase(name: string): URL {
  const url = new URL(baseUrl as string);
  url.pathname = `/${name}`;
  return url;
}

async function createDatabase(name: string): Promise<pg.Client | undefined> {
  const adminUrl = new URL(baseUrl as string);
  adminUrl.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  admin.on("error", (error: Error & { code?: string }) => {
    console.error("Migration test connection error", { code: error.code });
  });
  await connectWithRetry(() => admin.connect());

  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "42501" || code === "3D000") {
      await admin.end();
      return undefined;
    }
    await admin.end();
    throw error;
  }

  await admin.end();
  const client = new pg.Client({ connectionString: withDatabase(name).toString() });
  client.on("error", (error: Error & { code?: string }) => {
    console.error("Migration test connection error", { code: error.code });
  });
  await connectWithRetry(() => client.connect());
  return client;
}

async function dropDatabase(name: string): Promise<void> {
  const adminUrl = new URL(baseUrl as string);
  adminUrl.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  admin.on("error", (error: Error & { code?: string }) => {
    console.error("Migration test connection error", { code: error.code });
  });
  await connectWithRetry(() => admin.connect());
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.end();
}

test("applies once, checksums, and refuses out-of-order files", async (t) => {
  const name = `learn_mcp_migrate_test_${process.pid}`;
  const client = await createDatabase(name);
  if (client === undefined) {
    t.skip("database user cannot CREATE DATABASE; skipping runner test");
    return;
  }

  const dir = await mkdtemp(join(tmpdir(), "learn-mcp-migrate-"));

  try {
    await writeFile(join(dir, "0001_one.sql"), "CREATE TABLE one (id int);\n");
    await writeFile(join(dir, "0002_two.sql"), "CREATE TABLE two (id int);\n");

    // 1. Fresh database: both files apply in order.
    const first = await runMigrations(client, dir);
    assert.deepEqual(first, { applied: ["0001_one.sql", "0002_two.sql"], skipped: 0 });
    assert.deepEqual(readMigrations(dir).map((file) => file.filename), [
      "0001_one.sql",
      "0002_two.sql",
    ]);

    // 2. A second run is a no-op.
    const second = await runMigrations(client, dir);
    assert.deepEqual(second, { applied: [], skipped: 2 });

    // 3. Editing an applied file is refused.
    await writeFile(join(dir, "0001_one.sql"), "CREATE TABLE one (id bigint);\n");
    await assert.rejects(
      () => runMigrations(client, dir),
      /contents changed/,
    );

    // 4. A late lower-numbered file is refused. Reset the schema first, so
    // this is a clean database with only 0002 applied.
    await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    const lateDir = await mkdtemp(join(tmpdir(), "learn-mcp-late-"));
    await writeFile(join(lateDir, "0002_two.sql"), "CREATE TABLE two (id int);\n");
    await runMigrations(client, lateDir);
    await writeFile(join(lateDir, "0001_one.sql"), "CREATE TABLE one (id int);\n");
    await assert.rejects(
      () => runMigrations(client, lateDir),
      /pending but an earlier-numbered/,
    );

    await rm(lateDir, { recursive: true, force: true });
  } finally {
    await client.end();
    await dropDatabase(name);
    await rm(dir, { recursive: true, force: true });
  }
});
