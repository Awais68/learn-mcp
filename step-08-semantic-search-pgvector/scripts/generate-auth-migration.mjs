/**
 * Generates the D1 migration for Better Auth's tables.
 *
 * Better Auth decides its own schema from the plugins you enable, so the
 * tables are not something to write by hand. The published `@better-auth/cli`
 * is several minor versions behind the library this step pins, so instead of
 * trusting it this script asks the library itself: `getMigrations` builds the
 * plan `auth migrate` would run, and `compileMigrations` prints it as SQL.
 *
 * It runs in Node, not in the Worker, against a throwaway in-memory SQLite
 * database — the schema depends on the plugin set, not on which SQLite is
 * underneath, and both D1 and node:sqlite are SQLite. An empty database means
 * the diff is "create everything", which is what a first migration is.
 *
 * Usage, from inside this step's folder:
 *
 *   node scripts/generate-auth-migration.mjs > migrations/0001_better_auth.sql
 */

import { DatabaseSync } from "node:sqlite";
import { getMigrations } from "better-auth/db/migration";

import { authOptions } from "../src/auth.ts";

const options = authOptions({
  database: new DatabaseSync(":memory:"),
  // Only the shape of the schema is wanted here. These two values are not
  // written into it; the deployed Worker supplies the real ones.
  baseURL: "https://example.invalid",
  secret: "schema-generation-only-not-a-real-secret",
});

const { compileMigrations } = await getMigrations(options);
const sql = await compileMigrations();

process.stdout.write(
  [
    "-- Better Auth schema for Cloudflare D1 (auth data only).",
    "--",
    "-- Generated, not hand-written: see scripts/generate-auth-migration.mjs.",
    "-- Regenerate it whenever the plugin set in src/auth.ts changes, and",
    "-- review the diff before applying it.",
    "",
    sql.trim(),
    "",
  ].join("\n"),
);
