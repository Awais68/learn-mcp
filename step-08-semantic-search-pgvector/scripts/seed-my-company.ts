/**
 * Copies the demo company's sales data to another company.
 *
 * A real sign-in company starts empty. This script gives it the same demo
 * rows, under its own `org_id`, so a learner can connect Claude to their own
 * Better Auth company and still see data.
 *
 * Usage:
 *   npm run seed:my-company -- --org-id <org-id> --company-name "My Company"
 *
 * Find the org id in Better Auth's D1 organization table; see NOTES.md.
 */
import pg from "pg";

import { databaseName, databaseUrl, loadEnvFile } from "./env.ts";

const DEMO_ORG = "org_demo_stockroom";

type Options = {
  orgId: string;
  companyName: string;
  fromOrgId: string;
  envFile: string;
};

class SeedOptionsError extends Error {}

function parseOptions(args: string[]): Options {
  const value = (name: string): string | undefined => {
    const index = args.indexOf(`--${name}`);
    if (index >= 0) return args[index + 1];
    const prefix = `--${name}=`;
    return args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
  };

  const orgId = value("org-id");
  if (orgId === undefined || orgId.trim() === "") {
    throw new SeedOptionsError(
      '--org-id is required. Example: npm run seed:my-company -- --org-id <id> --company-name "My Company"',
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
  if (options.orgId === DEMO_ORG || options.orgId === options.fromOrgId) {
    throw new SeedOptionsError("The target org id is the demo org id; choose another company.");
  }

  loadEnvFile(options.envFile);
  const url = databaseUrl();
  const client = new pg.Client({ connectionString: url });
  client.on("error", (error: Error & { code?: string }) => {
    console.error("Seed database connection error", { code: error.code });
  });
  await client.connect();

  console.log(`database: ${databaseName(url)}`);
  console.log(`copying ${options.fromOrgId} -> ${options.orgId}`);

  try {
    await client.query("BEGIN");

    await client.query(
      `INSERT INTO public.companies (org_id, name)
       VALUES ($1, $2)
       ON CONFLICT (org_id) DO NOTHING`,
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
         (org_id, product_id, name, category_id, list_price)
       SELECT $1, product_id, name, category_id, list_price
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

    await client.query(
      `INSERT INTO staging.flat_sales
         (org_id, order_ref, ordered_on, customer_name, customer_email,
          customer_city, product_cell, quantity_cell, unit_price_cell,
          category_name)
       SELECT $1, order_ref, ordered_on, customer_name, customer_email,
              customer_city, product_cell, quantity_cell, unit_price_cell,
              category_name
         FROM staging.flat_sales AS source
        WHERE source.org_id = $2
          AND NOT EXISTS (
            SELECT 1 FROM staging.flat_sales AS target WHERE target.org_id = $1
          )`,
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
  process.exitCode = 1;
  if (error instanceof SeedOptionsError) {
    console.error(error.message);
    return;
  }
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code ?? "") : "";
  console.error(`Could not seed company data${code ? ` (database error ${code})` : ""}. Check the options, database configuration, and connectivity; details were withheld to protect credentials.`);
});
