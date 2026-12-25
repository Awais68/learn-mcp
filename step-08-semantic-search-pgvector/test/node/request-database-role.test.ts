import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { RequestDatabase } from "../../src/db/client.ts";
import { databaseUrl, loadEnvFile } from "../../scripts/env.ts";

loadEnvFile(".env.test");

const TEST_TENANT = "org_role_reset_test";
let connectionString: string;

before(() => {
  connectionString = databaseUrl("TEST_DATABASE_URL");
});

async function withDatabase<T>(dropPrivileges: boolean, fn: (db: RequestDatabase) => Promise<T>): Promise<T> {
  const db = new RequestDatabase(connectionString, dropPrivileges);
  try {
    return await fn(db);
  } finally {
    await db.close();
  }
}

describe("RequestDatabase pooled role cleanup", () => {
  it("resets connector role and tenant before owner use, and drops owner privileges for the next request", async () => {
    await withDatabase(true, async (db) => {
      await db.forTenant(TEST_TENANT, async (tx) => {
        const { rows } = await tx.query<{ current_user: string; tenant_id: string }>(
          "SELECT current_user, current_setting('app.tenant_id', true) AS tenant_id",
        );
        assert.equal(rows[0]?.current_user, "stockroom_connector");
        assert.equal(rows[0]?.tenant_id, TEST_TENANT);
      });
    });

    await withDatabase(false, async (db) => {
      const { rows } = await db.query<{ current_user: string }>("SELECT current_user");
      assert.notEqual(rows[0]?.current_user, "stockroom_connector");
    });

    await withDatabase(false, async (db) => {
      await db.query("SELECT current_user");
    });

    await withDatabase(true, async (db) => {
      await db.forTenant(TEST_TENANT, async (tx) => {
        const { rows } = await tx.query<{ current_user: string; rolbypassrls: boolean }>(
          `SELECT current_user, rolbypassrls
             FROM pg_roles
            WHERE rolname = current_user`,
        );
        assert.equal(rows[0]?.current_user, "stockroom_connector");
        assert.equal(rows[0]?.rolbypassrls, false);
      });
    });
  });
});
