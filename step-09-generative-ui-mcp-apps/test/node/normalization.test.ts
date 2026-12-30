import { assertTestDatabase } from '../../scripts/test-database-guard.ts';
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";

import pg from "pg";

import { loadEnvFile } from "../../scripts/env.ts";
import { connectWithRetry } from "./retry-connect.ts";
import { readMigrations, runMigrations } from "../../scripts/migrate.ts";

loadEnvFile(".env.test");
assertTestDatabase(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL);
const url = process.env.TEST_DATABASE_URL;
if (url === undefined || url.trim() === "") {
  throw new Error("TEST_DATABASE_URL is required for normalization tests.");
}

const DEMO = "org_demo_stockroom";
const runFile = promisify(execFile);

test("normalized demo counts, revenue, and integrity constraints", async () => {
  const client = new pg.Client({ connectionString: url });
  client.on("error", (error: Error & { code?: string }) => {
    console.error("Normalization test database error", { code: error.code });
  });
  await connectWithRetry(() => client.connect());

  try {
    const migrationsDir = "db/migrations";
    assert.deepEqual(await runMigrations(client, migrationsDir), {
      applied: [],
      skipped: readMigrations(migrationsDir).length,
    });
    const counts = await client.query<{
      one_nf: number;
      customers: number;
      categories: number;
      products: number;
      orders: number;
      order_items: number;
    }>(
      `SELECT
        (SELECT count(*)::int FROM staging.flat_sales_1nf WHERE org_id=$1) AS one_nf,
        (SELECT count(*)::int FROM public.customers WHERE org_id=$1) AS customers,
        (SELECT count(*)::int FROM public.categories WHERE org_id=$1) AS categories,
        (SELECT count(*)::int FROM public.products WHERE org_id=$1) AS products,
        (SELECT count(*)::int FROM public.orders WHERE org_id=$1) AS orders,
        (SELECT count(*)::int FROM public.order_items WHERE org_id=$1) AS order_items`,
      [DEMO],
    );
    assert.deepEqual(counts.rows[0], {
      one_nf: 492,
      customers: 40,
      categories: 6,
      products: 25,
      orders: 126,
      order_items: 491,
    });
    console.log("demo row counts:", counts.rows[0]);

    const totals = await client.query<{ before_total: string; after_total: string }>(
      `SELECT
        (SELECT sum(quantity * unit_price)::numeric(12,2) FROM staging.flat_sales_1nf WHERE org_id=$1) AS before_total,
        (SELECT sum(quantity * unit_price)::numeric(12,2) FROM public.order_items WHERE org_id=$1) AS after_total`,
      [DEMO],
    );
    assert.equal(totals.rows[0]?.after_total, totals.rows[0]?.before_total);
    console.log("1NF and final revenue:", totals.rows[0]?.before_total, totals.rows[0]?.after_total);

    const orphan = await client.query(
      `SELECT count(*)::int AS count
         FROM public.order_items i
         LEFT JOIN public.orders o USING (org_id, order_id)
         LEFT JOIN public.products p USING (org_id, product_id)
        WHERE i.org_id=$1 AND (o.order_id IS NULL OR p.product_id IS NULL)`,
      [DEMO],
    );
    assert.equal(orphan.rows[0]?.count, 0);

    await client.query("BEGIN");
    await assert.rejects(
      client.query(
        `INSERT INTO public.order_items
          (org_id, order_id, order_line_no, product_id, quantity, unit_price)
         VALUES ($1, 'SO-1000', 990, 'Atlas Widget', -3, 1.00)`,
        [DEMO],
      ),
      { code: "23514" },
    );
    await client.query("ROLLBACK");

    const targetOrg = "org_seed_script_test";
    const seedArgs = [
      "--experimental-strip-types",
      "scripts/seed-my-company.ts",
      "--org-id",
      targetOrg,
      "--env-file",
      ".env.test",
    ];
    const seedEnv = { ...process.env, DATABASE_URL: url };
    await assert.rejects(
      runFile(
        process.execPath,
        ["--experimental-strip-types", "scripts/seed-my-company.ts", "--org-id", DEMO],
        { env: seedEnv },
      ),
      /demo org id/,
    );
    await runFile(process.execPath, seedArgs, { env: seedEnv });
    const seeded = await client.query(
      `SELECT
        (SELECT count(*)::int FROM public.customers WHERE org_id=$1) AS customers,
        (SELECT count(*)::int FROM public.order_items WHERE org_id=$1) AS items,
        (SELECT count(*)::int FROM staging.flat_sales WHERE org_id=$1) AS raw_rows`,
      [targetOrg],
    );
    await runFile(process.execPath, seedArgs, { env: seedEnv });
    const seededAgain = await client.query(
      `SELECT
        (SELECT count(*)::int FROM public.customers WHERE org_id=$1) AS customers,
        (SELECT count(*)::int FROM public.order_items WHERE org_id=$1) AS items,
        (SELECT count(*)::int FROM staging.flat_sales WHERE org_id=$1) AS raw_rows`,
      [targetOrg],
    );
    assert.deepEqual(seededAgain.rows, seeded.rows);
    await client.query("BEGIN");
    await client.query("DELETE FROM staging.flat_sales WHERE org_id=$1", [targetOrg]);
    await client.query("DELETE FROM public.order_items WHERE org_id=$1", [targetOrg]);
    await client.query("DELETE FROM public.orders WHERE org_id=$1", [targetOrg]);
    await client.query("DELETE FROM public.products WHERE org_id=$1", [targetOrg]);
    await client.query("DELETE FROM public.categories WHERE org_id=$1", [targetOrg]);
    await client.query("DELETE FROM public.customers WHERE org_id=$1", [targetOrg]);
    await client.query("DELETE FROM public.companies WHERE org_id=$1", [targetOrg]);
    await client.query("COMMIT");

    await client.query("BEGIN");
    try {
      await client.query("INSERT INTO public.companies (org_id, name) VALUES ('org_probe', 'Probe')");
      await client.query("INSERT INTO public.categories (org_id, category_id, name) VALUES ('org_probe', 'probe', 'Probe')");
      await client.query("INSERT INTO public.products (org_id, product_id, name, category_id, list_price) VALUES ('org_probe', 'probe-product', 'Probe', 'probe', 1.00)");
      await assert.rejects(
        client.query(
          `INSERT INTO public.order_items
            (org_id, order_id, order_line_no, product_id, quantity, unit_price)
           VALUES ($1, 'SO-1000', 991, 'probe-product', 1, 1.00)`,
          [DEMO],
        ),
        { code: "23503" },
      );
    } finally {
      await client.query("ROLLBACK");
    }

    await client.query("BEGIN");
    await assert.rejects(
      client.query(
        `INSERT INTO public.customers (org_id, customer_id, name, email, city)
         VALUES ($1, 'probe-customer', 'Probe', 'AMINA@KARACHIFOODS.EXAMPLE', 'Karachi')`,
        [DEMO],
      ),
      { code: "23505" },
    );
    await client.query("ROLLBACK");
  } finally {
    await client.end();
  }
});
