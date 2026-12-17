/**
 * A tiny forward-only migration runner for the business database.
 *
 * Why not a library? Step 05 has to teach what a migration is, and this
 * runner is small enough to read: numbered files, each in one transaction,
 * a checksum so an applied file cannot change silently, and an advisory lock
 * so two deploys cannot race.
 *
 * The files must not contain `BEGIN`/`COMMIT`; the runner owns the
 * transaction boundaries.
 *
 * Usage:
 *   npm run db:migrate
 *   npm run db:status
 *   npm run db:migrate -- --env-file .dev.vars
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";

import { databaseName, databaseUrl, loadEnvFile } from "./env.ts";

const MIGRATIONS_DIR = "db/migrations";
const LOCK_KEY = "7231905";

export type MigrationFile = {
  filename: string;
  sql: string;
  sha256: string;
};

export type MigrationStatus = {
  applied: Array<{ filename: string; sha256: string; appliedAt: string }>;
  pending: MigrationFile[];
  changed: string[];
};

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationError";
  }
}

export function readMigrations(dir = MIGRATIONS_DIR): MigrationFile[] {
  const filenames = readdirSync(dir)
    .filter((name) => /^\d{3,}_.+\.sql$/.test(name))
    .sort();

  return filenames.map((filename) => {
    const sql = readFileSync(join(dir, filename), "utf8");
    return { filename, sql, sha256: sha256(sql) };
  });
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function migrationNumber(filename: string): number {
  const match = /^(\d+)_/.exec(filename);
  if (match?.[1] === undefined) {
    throw new MigrationError(`Migration filename has no number: ${filename}`);
  }
  return Number(match[1]);
}

async function ensureTable(client: pg.Client): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename text PRIMARY KEY,
      sha256 text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
}

async function appliedRows(
  client: pg.Client,
): Promise<Array<{ filename: string; sha256: string; applied_at: string }>> {
  const result = await client.query<{
    filename: string;
    sha256: string;
    applied_at: Date | string;
  }>("SELECT filename, sha256, applied_at FROM schema_migrations ORDER BY filename");

  return result.rows.map((row) => ({
    filename: row.filename,
    sha256: row.sha256,
    applied_at:
      row.applied_at instanceof Date
        ? row.applied_at.toISOString()
        : String(row.applied_at),
  }));
}

/** Applies every pending file in order. Returns what changed this run. */
export async function runMigrations(
  client: pg.Client,
  dir = MIGRATIONS_DIR,
  log: (message: string) => void = () => {},
): Promise<{ applied: string[]; skipped: number }> {
  const files = readMigrations(dir);
  await ensureTable(client);

  await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
  try {
    const applied = new Map(
      (await appliedRows(client)).map((row) => [row.filename, row.sha256]),
    );

    let highestApplied = 0;
    for (const filename of applied.keys()) {
      highestApplied = Math.max(highestApplied, migrationNumber(filename));
    }

    const appliedNow: string[] = [];
    let skipped = 0;

    for (const file of files) {
      const recorded = applied.get(file.filename);

      if (recorded !== undefined) {
        if (recorded !== file.sha256) {
          throw new MigrationError(
            `${file.filename} was already applied but its contents changed. ` +
              "Add a new migration instead of editing an applied one.",
          );
        }
        skipped += 1;
        continue;
      }

      if (migrationNumber(file.filename) < highestApplied) {
        throw new MigrationError(
          `${file.filename} is pending but an earlier-numbered migration has ` +
            "already run. Add a new file with a higher number instead.",
        );
      }

      await client.query("BEGIN");
      try {
        await client.query(file.sql);
        await client.query(
          "INSERT INTO schema_migrations (filename, sha256) VALUES ($1, $2)",
          [file.filename, file.sha256],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        const message = error instanceof Error ? error.message : String(error);
        throw new MigrationError(`${file.filename} failed: ${message}`);
      }

      appliedNow.push(file.filename);
      highestApplied = migrationNumber(file.filename);
      log(`applied ${file.filename}`);
    }

    return { applied: appliedNow, skipped };
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
  }
}

/** Reads the same bookkeeping without running anything. */
export async function migrationStatus(
  client: pg.Client,
  dir = MIGRATIONS_DIR,
): Promise<MigrationStatus> {
  const files = readMigrations(dir);
  await ensureTable(client);
  const rows = await appliedRows(client);
  const applied = new Map(rows.map((row) => [row.filename, row.sha256]));

  const pending: MigrationFile[] = [];
  const changed: string[] = [];

  for (const file of files) {
    const recorded = applied.get(file.filename);
    if (recorded === undefined) {
      pending.push(file);
    } else if (recorded !== file.sha256) {
      changed.push(file.filename);
    }
  }

  return {
    applied: rows.map((row) => ({
      filename: row.filename,
      sha256: row.sha256,
      appliedAt: row.applied_at,
    })),
    pending,
    changed,
  };
}

function envFileArg(args: string[]): string {
  const index = args.indexOf("--env-file");
  if (index >= 0) {
    const value = args[index + 1];
    if (value === undefined) throw new Error("--env-file needs a path");
    return value;
  }
  return ".dev.vars";
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0] ?? "up";

  if (command === "--help" || command === "help") {
    console.log(
      "Usage: npm run db:migrate [-- --env-file .dev.vars]\n" +
        "       npm run db:status  [-- --env-file .dev.vars]",
    );
    return;
  }

  if (command !== "up" && command !== "status") {
    throw new Error(`Unknown command "${command}". Use "up" or "status".`);
  }

  loadEnvFile(envFileArg(args));
  const url = databaseUrl();
  const client = new pg.Client({ connectionString: url });
  client.on("error", (error: Error & { code?: string }) => {
    console.error("Migration database connection error", { code: error.code });
  });

  await client.connect();
  console.log(`database: ${databaseName(url)}`);

  try {
    if (command === "status") {
      const status = await migrationStatus(client);
      console.log(`applied: ${status.applied.length}`);
      for (const row of status.applied) {
        console.log(`  ${row.filename}  ${row.appliedAt}`);
      }
      console.log(`pending: ${status.pending.length}`);
      for (const file of status.pending) console.log(`  ${file.filename}`);
      if (status.changed.length > 0) {
        console.log(`changed after apply: ${status.changed.join(", ")}`);
        process.exitCode = 1;
      }
      return;
    }

    const result = await runMigrations(client, MIGRATIONS_DIR, (message) =>
      console.log(message),
    );
    console.log(
      `done: ${result.applied.length} applied, ${result.skipped} already applied`,
    );
  } finally {
    await client.end();
  }
}

// Only run when invoked directly, so tests can import the functions.
if (process.argv[1]?.endsWith("migrate.ts") === true) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
