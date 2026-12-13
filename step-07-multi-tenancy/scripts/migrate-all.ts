import pg from "pg";

import { databaseName, loadEnvFile } from "./env.ts";
import { runMigrations } from "./migrate.ts";
import { migrationTargets } from "../src/tenant-router.ts";

async function main(): Promise<void> {
  loadEnvFile(".dev.vars");
  const targets = migrationTargets({
    DATABASE_URL: process.env.DATABASE_URL,
    ENTERPRISE_DATABASE_URL: process.env.ENTERPRISE_DATABASE_URL,
  });
  if (targets.length === 0) {
    throw new Error("Set DATABASE_URL and optionally ENTERPRISE_DATABASE_URL in .dev.vars.");
  }

  for (const target of targets) {
    const client = new pg.Client({ connectionString: target.connectionString });
    client.on("error", (error: Error & { code?: string }) => {
      console.error("Migration database connection error", { code: error.code });
    });
    await client.connect();
    try {
      console.log(`database target: ${target.name} (${databaseName(target.connectionString)})`);
      const result = await runMigrations(client, "db/migrations", (message) =>
        console.log(`  ${message}`),
      );
      console.log(`  done: ${result.applied.length} applied, ${result.skipped} already applied`);
    } finally {
      await client.end();
    }
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unknown migration failure";
  console.error(`Migration failed: ${message}`);
  process.exitCode = 1;
});
