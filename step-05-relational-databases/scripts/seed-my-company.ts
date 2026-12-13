/**
 * Copies the demo company's sales data to another company.
 *
 * A real sign-in company starts empty. This script gives it the same demo
 * rows, under its own `org_id`, so a learner can connect Claude to their own
 * Better Auth company and still see data.
 *
 * Usage:
 *   npm run db:seed -- --org-id <uuid> --company-name "My Company"
 *
 * Find the org id in the D1 `organization` table (the id of the company the
 * person picked when they connected), or in their MCP token's `org_id` claim.
 */
import pg from "pg";

import { databaseName, databaseUrl, loadEnvFile } from "./env.ts";

const DEMO_ORG = "00000000-0000-0000-0000-000000000001";

type Options = {
  orgId: string;
  companyName: string;
  fromOrgId: string;
  envFile: string;
};

function parseOptions(args: string[]): Options {
  const value = (name: string): string | undefined => {
    const index = args.indexOf(`--${name}`);
    if (index >= 0) return args[index + 1];
    const prefix = `--${name}=`;
    return args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
  };

  const orgId = value("org-id");
  if (orgId === undefined || orgId.trim() === "") {
    throw new Error(
      '--org-id is required. Example: npm run db:seed -- --org-id <uuid> --company-name "My Company"',
    );
  }

  return {
    orgId: orgId.trim(),
    companyName: value("company-name")?.trim() || "My Company",
    fromOrgId: value("from-org")?.trim() || DEMO_ORG,
    envFile: value("env-file")?.trim() || ".dev.vars",
  };
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  if (options.orgId === options.fromOrgId) {
    throw new Error("The target org id is the demo org id; choose another company.");
  }

  loadEnvFile(options.envFile);
  const url = databaseUrl();
  const client = new pg.Client({ connectionString: url });
  await client.connect();

  console.log(`database: ${databaseName(url)}`);
  console.log(`copying ${options.fromOrgId} -> ${options.orgId}`);

  try {
    await client.query("BEGIN");

    await client.query(
      `INSERT INTO public.companies (org_id, name)
       VALUES ($1, $2)
       ON CONFLICT (org_id) DO UPDATE SET name = EXCLUDED.name`,
      [options.orgId, options.companyName],
    );

    await client.query(
      `INSERT INTO public.customers
         (org_id, customer_id, name, email, city, created_at)
       SELECT $1, customer_id, name, email, city, created_at
         FROM public.customers WHERE org_id = $2
       ON CONFLICT DO NOTHING`,
      [options.orgId, options.fromOrgId],
    );

    await client.query(
      `INSERT INTO public.categories
         (org_id, category_id, name)
       SELECT $1, category_id, name
         FROM public.categories WHERE org_id = $2
       ON CONFLICT DO NOTHING`,
      [options.orgId, options.fromOrgId],
    );

    await client.query(
      `INSERT INTO public.products
         (org_id, product_id, name, category_id, unit_price)
       SELECT $1, product_id, name, category_id, unit_price
         FROM public.products WHERE org_id = $2
       ON CONFLICT DO NOTHING`,
      [options.orgId, options.fromOrgId],
    );

    await client.query(
      `INSERT INTO public.orders
         (org_id, order_id, order_ref, customer_id, ordered_on, status, created_at)
       SELECT $1, order_id, order_ref, customer_id, ordered_on, status, created_at
         FROM public.orders WHERE org_id = $2
       ON CONFLICT DO NOTHING`,
      [options.orgId, options.fromOrgId],
    );

    await client.query(
      `INSERT INTO public.order_items
         (org_id, order_id, order_line_no, product_id, quantity, unit_price)
       SELECT $1, order_id, order_line_no, product_id, quantity, unit_price
         FROM public.order_items WHERE org_id = $2
       ON CONFLICT DO NOTHING`,
      [options.orgId, options.fromOrgId],
    );

    // Staging rows have no natural key, so replace this company's copy
    // instead of trying to match them one by one.
    await client.query("DELETE FROM staging.flat_sales WHERE org_id = $1", [
      options.orgId,
    ]);
    await client.query(
      `INSERT INTO staging.flat_sales
         (org_id, order_ref, ordered_on, customer_name, customer_email,
          customer_city, product_cell, quantity_cell, unit_price_cell,
          category_name)
       SELECT $1, order_ref, ordered_on, customer_name, customer_email,
              customer_city, product_cell, quantity_cell, unit_price_cell,
              category_name
         FROM staging.flat_sales WHERE org_id = $2`,
      [options.orgId, options.fromOrgId],
    );

    await client.query("COMMIT");

    const counts = await client.query<{
      customers: number;
      products: number;
      orders: number;
      order_items: number;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM public.customers WHERE org_id = $1) AS customers,
         (SELECT COUNT(*)::int FROM public.products WHERE org_id = $1) AS products,
         (SELECT COUNT(*)::int FROM public.orders WHERE org_id = $1) AS orders,
         (SELECT COUNT(*)::int FROM public.order_items WHERE org_id = $1) AS order_items`,
      [options.orgId],
    );

    const row = counts.rows[0];
    console.log(
      `seeded ${options.companyName}: ` +
        `${row?.customers ?? 0} customers, ${row?.products ?? 0} products, ` +
        `${row?.orders ?? 0} orders, ${row?.order_items ?? 0} order lines`,
    );
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
