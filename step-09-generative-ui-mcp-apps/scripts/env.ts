import { assertTestDatabase } from './test-database-guard.ts';
/** Small env helpers shared by the migration and seed scripts. */
import { existsSync, readFileSync } from "node:fs";

/**
 * Reads `KEY=value` lines without adding a dependency.
 *
 * A value already in the real environment wins, so a shell variable can
 * override the file. Quotes around a value are removed; everything after an
 * unquoted `#` is a comment.
 */
export function loadEnvFile(path = ".dev.vars"): void {
  if (!existsSync(path)) return;

  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;

    const equals = trimmed.indexOf("=");
    if (equals <= 0) continue;

    const key = trimmed.slice(0, equals).trim();
    let value = trimmed.slice(equals + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      const comment = value.indexOf(" #");
      if (comment >= 0) value = value.slice(0, comment).trim();
    }

    if (process.env[key] === undefined) process.env[key] = value;
  }
}

/** The connection string, with a clear error instead of an empty connect. */
export function databaseUrl(name = "DATABASE_URL"): string {
  const url = process.env[name]?.trim();
  if (url === undefined || url === "") {
    throw new Error(
      `${name} is not set. Add it to .dev.vars or pass it in the environment.`,
    );
  }
  if (name === "TEST_DATABASE_URL") assertTestDatabase(url, process.env.DATABASE_URL);
  return url;
}

/** Only the database name, for a log line that is safe to paste in an issue. */
export function databaseName(url: string): string {
  try {
    const name = new URL(url).pathname.replace(/^\//, "");
    return name === "" ? "(no database name)" : name;
  } catch {
    return "(unparseable connection string)";
  }
}
