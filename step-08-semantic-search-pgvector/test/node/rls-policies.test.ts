/**
 * RLS policy tests that run as stockroom_connector (NOBYPASSRLS).
 *
 * The existing test suite connects as neondb_owner, which bypasses RLS.
 * These tests use SET LOCAL ROLE stockroom_connector inside a transaction
 * so the real NOBYPASSRLS enforcement is exercised, without needing a
 * separate connection string or secret.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import pg from "pg";

import { databaseUrl, loadEnvFile } from "../../scripts/env.ts";
import { connectWithRetry } from "./retry-connect.ts";

loadEnvFile(".dev.vars");

const TENANT_A = "org_rls_test_a";
const TENANT_B = "org_rls_test_b";

// Every business table with org_id, grouped by schema.
const PUBLIC_TABLES = [
  "public.companies",
  "public.customers",
  "public.categories",
  "public.products",
  "public.orders",
  "public.order_items",
] as const;

const STAGING_TABLES = [
  "staging.flat_sales",
  "staging.flat_sales_1nf",
  "staging.customers_2nf",
  "staging.products_2nf",
  "staging.orders_2nf",
  "staging.order_lines_2nf",
] as const;

const ALL_TABLES = [...PUBLIC_TABLES, ...STAGING_TABLES] as const;

// Tables we seed test data into (the other staging tables have only demo data).
const SEEDED_TABLES = [...PUBLIC_TABLES, "staging.flat_sales"] as const;

let client: pg.Client;

before(async () => {
  client = new pg.Client({ connectionString: databaseUrl("TEST_DATABASE_URL") });
  client.on("error", (error: Error & { code?: string }) => {
    console.error("RLS test connection error", { code: error.code });
  });
  await connectWithRetry(() => client.connect());

  // Ensure the connector role exists and has DML privileges.
  // The vitest global-setup does this too, but re-applying is idempotent.
  const { rows: roleRows } = await client.query(
    "SELECT 1 FROM pg_roles WHERE rolname = 'stockroom_connector'",
  );
  if (roleRows.length === 0) {
    await client.query("CREATE ROLE stockroom_connector NOBYPASSRLS NOLOGIN");
  }
  await client.query(`
    GRANT USAGE ON SCHEMA public  TO stockroom_connector;
    GRANT USAGE ON SCHEMA staging TO stockroom_connector;
    GRANT SELECT, INSERT, UPDATE, DELETE
      ON ALL TABLES IN SCHEMA public  TO stockroom_connector;
    GRANT SELECT, INSERT, UPDATE, DELETE
      ON ALL TABLES IN SCHEMA staging TO stockroom_connector;
  `);
  await client.query("GRANT stockroom_connector TO current_user").catch(() => {});

  // Seed two companies with minimal data as the owner role, before
  // switching to the connector.
  await client.query("BEGIN");
  await client.query("RESET ROLE");
  try {
    // Company A
    await client.query(
      `INSERT INTO public.companies (org_id, name)
       VALUES ($1, 'RLS Test A')
       ON CONFLICT (org_id) DO UPDATE SET name = EXCLUDED.name`,
      [TENANT_A],
    );
    await client.query(
      `INSERT INTO public.customers (org_id, customer_id, name, email, city)
       VALUES ($1, 'cust-a', 'Alice', 'alice@a.example', 'Karachi')
       ON CONFLICT DO NOTHING`,
      [TENANT_A],
    );
    await client.query(
      `INSERT INTO public.categories (org_id, category_id, name)
       VALUES ($1, 'cat-a', 'Widgets')
       ON CONFLICT DO NOTHING`,
      [TENANT_A],
    );
    await client.query(
      `INSERT INTO public.products (org_id, product_id, name, category_id, list_price)
       VALUES ($1, 'prod-a', 'Gizmo', 'cat-a', 10.00)
       ON CONFLICT DO NOTHING`,
      [TENANT_A],
    );
    await client.query(
      `INSERT INTO public.orders (org_id, order_id, order_ref, customer_id, ordered_on, status)
       VALUES ($1, 'ord-a', 'REF-A', 'cust-a', '2026-06-01', 'paid')
       ON CONFLICT DO NOTHING`,
      [TENANT_A],
    );
    await client.query(
      `INSERT INTO public.order_items (org_id, order_id, order_line_no, product_id, quantity, unit_price)
       VALUES ($1, 'ord-a', 1, 'prod-a', 2, 10.00)
       ON CONFLICT DO NOTHING`,
      [TENANT_A],
    );
    await client.query(
      `INSERT INTO staging.flat_sales (org_id, order_ref, ordered_on, customer_name, customer_email, customer_city, product_cell, quantity_cell, unit_price_cell, category_name)
       VALUES ($1, 'REF-A', '2026-06-01', 'Alice', 'alice@a.example', 'Karachi', 'Gizmo', '2', '10.00', 'Widgets')
       ON CONFLICT DO NOTHING`,
      [TENANT_A],
    );

    // Company B
    await client.query(
      `INSERT INTO public.companies (org_id, name)
       VALUES ($1, 'RLS Test B')
       ON CONFLICT (org_id) DO UPDATE SET name = EXCLUDED.name`,
      [TENANT_B],
    );
    await client.query(
      `INSERT INTO public.customers (org_id, customer_id, name, email, city)
       VALUES ($1, 'cust-b', 'Bob', 'bob@b.example', 'Lahore')
       ON CONFLICT DO NOTHING`,
      [TENANT_B],
    );
    await client.query(
      `INSERT INTO public.categories (org_id, category_id, name)
       VALUES ($1, 'cat-b', 'Gadgets')
       ON CONFLICT DO NOTHING`,
      [TENANT_B],
    );
    await client.query(
      `INSERT INTO public.products (org_id, product_id, name, category_id, list_price)
       VALUES ($1, 'prod-b', 'Doohickey', 'cat-b', 20.00)
       ON CONFLICT DO NOTHING`,
      [TENANT_B],
    );
    await client.query(
      `INSERT INTO public.orders (org_id, order_id, order_ref, customer_id, ordered_on, status)
       VALUES ($1, 'ord-b', 'REF-B', 'cust-b', '2026-07-01', 'paid')
       ON CONFLICT DO NOTHING`,
      [TENANT_B],
    );
    await client.query(
      `INSERT INTO public.order_items (org_id, order_id, order_line_no, product_id, quantity, unit_price)
       VALUES ($1, 'ord-b', 1, 'prod-b', 3, 20.00)
       ON CONFLICT DO NOTHING`,
      [TENANT_B],
    );
    await client.query(
      `INSERT INTO staging.flat_sales (org_id, order_ref, ordered_on, customer_name, customer_email, customer_city, product_cell, quantity_cell, unit_price_cell, category_name)
       VALUES ($1, 'REF-B', '2026-07-01', 'Bob', 'bob@b.example', 'Lahore', 'Doohickey', '3', '20.00', 'Gadgets')
       ON CONFLICT DO NOTHING`,
      [TENANT_B],
    );

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
});

after(async () => {
  try {
    // Clean up test data as owner, respecting FK order.
    await client.query("ROLLBACK").catch(() => {});
    await client.query("RESET ROLE");
    await client.query("DELETE FROM staging.flat_sales    WHERE org_id IN ($1, $2)", [TENANT_A, TENANT_B]);
    await client.query("DELETE FROM public.order_items   WHERE org_id IN ($1, $2)", [TENANT_A, TENANT_B]);
    await client.query("DELETE FROM public.orders        WHERE org_id IN ($1, $2)", [TENANT_A, TENANT_B]);
    await client.query("DELETE FROM public.products      WHERE org_id IN ($1, $2)", [TENANT_A, TENANT_B]);
    await client.query("DELETE FROM public.categories    WHERE org_id IN ($1, $2)", [TENANT_A, TENANT_B]);
    await client.query("DELETE FROM public.customers     WHERE org_id IN ($1, $2)", [TENANT_A, TENANT_B]);
    await client.query("DELETE FROM public.companies     WHERE org_id IN ($1, $2)", [TENANT_A, TENANT_B]);
  } finally {
    await client.end();
  }
});

/**
 * Runs a callback inside a transaction as stockroom_connector with the
 * given tenant set (or no tenant if omitted). Always rolls back so test
 * data is never modified by the connector role.
 */
async function asConnector(
  fn: () => Promise<void>,
  tenantId?: string,
): Promise<void> {
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL ROLE stockroom_connector");
    if (tenantId !== undefined) {
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    }
    await fn();
  } finally {
    await client.query("ROLLBACK");
  }
}

// ---------------------------------------------------------------------------
// 1. No tenant set → SELECT returns 0 rows (fail closed)
// ---------------------------------------------------------------------------
describe("RLS fail-closed: no tenant_id set", () => {
  for (const table of ALL_TABLES) {
    it(`${table}: SELECT returns 0 rows with no tenant_id`, async () => {
      await asConnector(async () => {
        const { rowCount } = await client.query(`SELECT * FROM ${table} WHERE org_id IN ($1, $2)`, [TENANT_A, TENANT_B]);
        assert.equal(rowCount, 0, `expected 0 rows from ${table} without tenant_id`);
      });
    });
  }
});

// ---------------------------------------------------------------------------
// 2. Tenant A set → sees only A's rows, never B's
// ---------------------------------------------------------------------------
describe("RLS isolation: tenant A sees only its own rows", () => {
  for (const table of SEEDED_TABLES) {
    it(`${table}: tenant A sees its rows`, async () => {
      await asConnector(async () => {
        const { rowCount } = await client.query(`SELECT * FROM ${table} WHERE org_id = $1`, [TENANT_A]);
        assert.ok(rowCount! > 0, `tenant A should have rows in ${table}`);
      }, TENANT_A);
    });
  }

  for (const table of ALL_TABLES) {
    it(`${table}: tenant A never sees B's rows`, async () => {
      await asConnector(async () => {
        const { rowCount } = await client.query(`SELECT * FROM ${table} WHERE org_id = $1`, [TENANT_B]);
        assert.equal(rowCount, 0, `tenant A must not see B's rows in ${table}`);
      }, TENANT_A);
    });
  }
});

// ---------------------------------------------------------------------------
// 3. WITH CHECK: tenant A cannot INSERT with org_id = B
// ---------------------------------------------------------------------------
describe("RLS WITH CHECK: cross-tenant INSERT rejected", () => {
  it("public.companies: INSERT with wrong org_id rejected", async () => {
    await asConnector(async () => {
      await assert.rejects(
        () => client.query(
          "INSERT INTO public.companies (org_id, name) VALUES ($1, 'Evil')",
          [TENANT_B],
        ),
        (err: Error) => err.message.includes("row-level security") || err.message.includes("policy"),
        "INSERT with wrong org_id should be rejected by WITH CHECK",
      );
    }, TENANT_A);
  });

  it("public.customers: INSERT with wrong org_id rejected", async () => {
    await asConnector(async () => {
      await assert.rejects(
        () => client.query(
          "INSERT INTO public.customers (org_id, customer_id, name, email, city) VALUES ($1, 'hack', 'Hacker', 'h@x.example', 'X')",
          [TENANT_B],
        ),
        (err: Error) => err.message.includes("row-level security") || err.message.includes("policy"),
      );
    }, TENANT_A);
  });

  it("public.categories: INSERT with wrong org_id rejected", async () => {
    await asConnector(async () => {
      await assert.rejects(
        () => client.query(
          "INSERT INTO public.categories (org_id, category_id, name) VALUES ($1, 'hack-cat', 'HackCat')",
          [TENANT_B],
        ),
        (err: Error) => err.message.includes("row-level security") || err.message.includes("policy"),
      );
    }, TENANT_A);
  });

  it("public.products: INSERT with wrong org_id rejected", async () => {
    await asConnector(async () => {
      await assert.rejects(
        () => client.query(
          "INSERT INTO public.products (org_id, product_id, name, category_id, list_price) VALUES ($1, 'hack-prod', 'HackProd', 'cat-b', 1.00)",
          [TENANT_B],
        ),
        (err: Error) => err.message.includes("row-level security") || err.message.includes("policy"),
      );
    }, TENANT_A);
  });

  it("public.orders: INSERT with wrong org_id rejected", async () => {
    await asConnector(async () => {
      await assert.rejects(
        () => client.query(
          "INSERT INTO public.orders (org_id, order_id, order_ref, customer_id, ordered_on, status) VALUES ($1, 'hack-ord', 'HACK-REF', 'cust-b', '2026-01-01', 'paid')",
          [TENANT_B],
        ),
        (err: Error) => err.message.includes("row-level security") || err.message.includes("policy"),
      );
    }, TENANT_A);
  });

  it("public.order_items: INSERT with wrong org_id rejected", async () => {
    await asConnector(async () => {
      await assert.rejects(
        () => client.query(
          "INSERT INTO public.order_items (org_id, order_id, order_line_no, product_id, quantity, unit_price) VALUES ($1, 'ord-b', 2, 'prod-b', 1, 1.00)",
          [TENANT_B],
        ),
        (err: Error) => err.message.includes("row-level security") || err.message.includes("policy"),
      );
    }, TENANT_A);
  });

  it("staging.flat_sales: INSERT with wrong org_id rejected", async () => {
    await asConnector(async () => {
      await assert.rejects(
        () => client.query(
          "INSERT INTO staging.flat_sales (org_id, order_ref, ordered_on, customer_name, customer_email, customer_city, product_cell, quantity_cell, unit_price_cell, category_name) VALUES ($1, 'HACK', '2026-01-01', 'X', 'x@x', 'X', 'X', '1', '1', 'X')",
          [TENANT_B],
        ),
        (err: Error) => err.message.includes("row-level security") || err.message.includes("policy"),
      );
    }, TENANT_A);
  });
});

// ---------------------------------------------------------------------------
// 4. UPDATE/DELETE on other tenant's rows affects 0 rows
// ---------------------------------------------------------------------------
describe("RLS isolation: UPDATE/DELETE on other tenant's rows affects 0 rows", () => {
  for (const table of ALL_TABLES) {
    it(`${table}: UPDATE on B's rows affects 0 rows when tenant is A`, async () => {
      await asConnector(async () => {
        // UPDATE with a condition that would match B's rows
        const result = await client.query(
          `UPDATE ${table} SET org_id = org_id WHERE org_id = $1`,
          [TENANT_B],
        );
        assert.equal(result.rowCount, 0, `UPDATE on ${table} must affect 0 of B's rows`);
      }, TENANT_A);
    });

    it(`${table}: DELETE on B's rows affects 0 rows when tenant is A`, async () => {
      await asConnector(async () => {
        const result = await client.query(
          `DELETE FROM ${table} WHERE org_id = $1`,
          [TENANT_B],
        );
        assert.equal(result.rowCount, 0, `DELETE on ${table} must affect 0 of B's rows`);
      }, TENANT_A);
    });
  }
});

// ---------------------------------------------------------------------------
// 5. Query that skips forTenant (no set_config) returns 0 rows
// ---------------------------------------------------------------------------
describe("RLS fail-closed: query without forTenant returns 0 rows", () => {
  for (const table of ALL_TABLES) {
    it(`${table}: SELECT * with no WHERE org_id and no set_config returns 0`, async () => {
      await asConnector(async () => {
        const { rowCount } = await client.query(`SELECT * FROM ${table}`);
        assert.equal(rowCount, 0, `${table} must return 0 rows without tenant context`);
      });
      // no tenantId passed → no set_config
    });
  }
});

// ---------------------------------------------------------------------------
// 6. Catalog tests
// ---------------------------------------------------------------------------
describe("RLS catalog: policy completeness", () => {
  it("every business table has relrowsecurity and relforcerowsecurity", async () => {
    for (const table of ALL_TABLES) {
      const [schema, name] = table.split(".");
      const { rows } = await client.query(
        `SELECT relrowsecurity, relforcerowsecurity
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1 AND c.relname = $2`,
        [schema, name],
      );
      assert.equal(rows.length, 1, `${table} must exist`);
      assert.equal(rows[0].relrowsecurity, true, `${table} must have RLS enabled`);
      assert.equal(rows[0].relforcerowsecurity, true, `${table} must force RLS`);
    }
  });

  it("every policy has both qual and with_check referencing app.tenant_id", async () => {
    for (const table of ALL_TABLES) {
      const [schema, name] = table.split(".");
      const { rows } = await client.query(
        `SELECT polname, pg_get_expr(polqual, polrelid) AS qual,
                pg_get_expr(polwithcheck, polrelid) AS with_check
         FROM pg_policy p
         JOIN pg_class c ON c.oid = p.polrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1 AND c.relname = $2`,
        [schema, name],
      );
      assert.ok(rows.length > 0, `${table} must have at least one policy`);
      for (const row of rows) {
        assert.ok(
          row.qual && row.qual.includes("app.tenant_id"),
          `${table} policy "${row.polname}" qual must reference app.tenant_id, got: ${row.qual}`,
        );
        assert.ok(
          row.with_check && row.with_check.includes("app.tenant_id"),
          `${table} policy "${row.polname}" with_check must reference app.tenant_id, got: ${row.with_check}`,
        );
      }
    }
  });

  it("no SECURITY DEFINER functions in public or staging", async () => {
    const { rows } = await client.query(
      `SELECT n.nspname, p.proname
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('public', 'staging') AND p.prosecdef = true`,
    );
    assert.equal(
      rows.length, 0,
      `Found SECURITY DEFINER functions: ${rows.map((r) => `${r.nspname}.${r.proname}`).join(", ")}`,
    );
  });

  it("no non-security_invoker views in public or staging", async () => {
    const { rows } = await client.query(
      `SELECT n.nspname, c.relname
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind = 'v' AND n.nspname IN ('public', 'staging')
         AND NOT coalesce(
           (SELECT (reloptions @> ARRAY['security_invoker=true'])
            FROM pg_class WHERE oid = c.oid), false)`,
    );
    // This is OK if there are no views at all
    assert.equal(
      rows.length, 0,
      `Found non-security_invoker views: ${rows.map((r) => `${r.nspname}.${r.relname}`).join(", ")}`,
    );
  });

  it("stockroom_connector has no TRUNCATE privilege on business tables", async () => {
    for (const table of ALL_TABLES) {
      const [schema, name] = table.split(".");
      const { rows } = await client.query(
        `SELECT has_table_privilege('stockroom_connector', $1, 'TRUNCATE') AS can_truncate`,
        [`${schema}.${name}`],
      );
      assert.equal(
        rows[0].can_truncate, false,
        `stockroom_connector must not have TRUNCATE on ${table}`,
      );
    }
  });
});
