/**
 * Test fixtures in Postgres.
 *
 * The Worker talks to the test database over TCP, the same way it will in
 * production. Tests use this helper for the one thing they need before a
 * sales tool can answer: a company with the demo rows in it.
 *
 * Each test company is a separate `org_id`, so two signed-in people are
 * genuinely isolated even though the tables are shared.
 */
import { env } from "cloudflare:test";

import { RequestDatabase } from "../src/db/client.ts";

export const DEMO_ORG = "org_demo_stockroom";

/** Copies the demo rows under `orgId`, replacing only that company's staging rows. */
export async function seedCompany(
  orgId: string,
  name = "Test Company",
): Promise<void> {
  const db = new RequestDatabase(env.TEST_DATABASE_URL, false);

  try {
    await db.query("BEGIN");
    // Inside the transaction so PgBouncer keeps the same server connection.
    await db.query("RESET ROLE");

    await db.query(
      `INSERT INTO public.companies (org_id, name)
       VALUES ($1, $2)
       ON CONFLICT (org_id) DO UPDATE SET name = EXCLUDED.name`,
      [orgId, name],
    );

    await db.query(
      `INSERT INTO public.customers
         (org_id, customer_id, name, email, city, created_at)
       SELECT $1, customer_id, name, email, city, created_at
         FROM public.customers WHERE org_id = $2
       ON CONFLICT DO NOTHING`,
      [orgId, DEMO_ORG],
    );

    await db.query(
      `INSERT INTO public.categories (org_id, category_id, name)
       SELECT $1, category_id, name
         FROM public.categories WHERE org_id = $2
       ON CONFLICT DO NOTHING`,
      [orgId, DEMO_ORG],
    );

    await db.query(
      `INSERT INTO public.products
         (org_id, product_id, name, category_id, list_price)
       SELECT $1, product_id, name, category_id, list_price
         FROM public.products WHERE org_id = $2
       ON CONFLICT DO NOTHING`,
      [orgId, DEMO_ORG],
    );

    await db.query(
      `INSERT INTO public.orders
         (org_id, order_id, order_ref, customer_id, ordered_on, status, created_at)
       SELECT $1, order_id, order_ref, customer_id, ordered_on, status, created_at
         FROM public.orders WHERE org_id = $2
       ON CONFLICT DO NOTHING`,
      [orgId, DEMO_ORG],
    );

    await db.query(
      `INSERT INTO public.order_items
         (org_id, order_id, order_line_no, product_id, quantity, unit_price)
       SELECT $1, order_id, order_line_no, product_id, quantity, unit_price
         FROM public.order_items WHERE org_id = $2
       ON CONFLICT DO NOTHING`,
      [orgId, DEMO_ORG],
    );

    await db.query("DELETE FROM staging.flat_sales WHERE org_id = $1", [orgId]);
    await db.query(
      `INSERT INTO staging.flat_sales
         (org_id, order_ref, ordered_on, customer_name, customer_email,
          customer_city, product_cell, quantity_cell, unit_price_cell,
          category_name)
       SELECT $1, order_ref, ordered_on, customer_name, customer_email,
              customer_city, product_cell, quantity_cell, unit_price_cell,
              category_name
         FROM staging.flat_sales WHERE org_id = $2`,
      [orgId, DEMO_ORG],
    );

    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await db.close();
  }
}

/**
 * Seeds a small, independent data set for a second company.
 *
 * The data is intentionally different from the demo company so that
 * cross-company tests can verify isolation in both directions: company B
 * never sees demo data, and the demo company never sees company B's data.
 *
 * Company B has:
 *   - 1 customer (Zainab, Lahore)
 *   - 1 category (Spices)
 *   - 1 product (Cardamom Box, 35.00)
 *   - 2 paid orders, 1 item each:
 *       B-001 on 2026-03-10: 4 × 35.00 = 140.00
 *       B-002 on 2026-05-20: 6 × 35.00 = 210.00
 *   - Total revenue: 350.00
 *   - 1 flat_sales row per order (clean, no anomalies)
 */
export async function seedSmallCompany(
  orgId: string,
  name = "Company B",
): Promise<void> {
  const db = new RequestDatabase(env.TEST_DATABASE_URL, false);

  try {
    await db.query("BEGIN");
    await db.query("RESET ROLE");

    await db.query(
      `INSERT INTO public.companies (org_id, name) VALUES ($1, $2)
       ON CONFLICT (org_id) DO UPDATE SET name = EXCLUDED.name`,
      [orgId, name],
    );

    await db.query(
      `INSERT INTO public.customers (org_id, customer_id, name, email, city)
       VALUES ($1, 'zainab@spiceworld.example', 'Zainab Raza', 'zainab@spiceworld.example', 'Lahore')
       ON CONFLICT DO NOTHING`,
      [orgId],
    );

    await db.query(
      `INSERT INTO public.categories (org_id, category_id, name)
       VALUES ($1, 'Spices', 'Spices')
       ON CONFLICT DO NOTHING`,
      [orgId],
    );

    await db.query(
      `INSERT INTO public.products (org_id, product_id, name, category_id, list_price)
       VALUES ($1, 'Cardamom Box', 'Cardamom Box', 'Spices', 35.00)
       ON CONFLICT DO NOTHING`,
      [orgId],
    );

    await db.query(
      `INSERT INTO public.orders (org_id, order_id, order_ref, customer_id, ordered_on, status)
       VALUES
         ($1, 'B-001', 'B-001', 'zainab@spiceworld.example', '2026-03-10', 'paid'),
         ($1, 'B-002', 'B-002', 'zainab@spiceworld.example', '2026-05-20', 'paid')
       ON CONFLICT DO NOTHING`,
      [orgId],
    );

    await db.query(
      `INSERT INTO public.order_items (org_id, order_id, order_line_no, product_id, quantity, unit_price)
       VALUES
         ($1, 'B-001', 1, 'Cardamom Box', 4, 35.00),
         ($1, 'B-002', 1, 'Cardamom Box', 6, 35.00)
       ON CONFLICT DO NOTHING`,
      [orgId],
    );

    await db.query("DELETE FROM staging.flat_sales WHERE org_id = $1", [orgId]);
    await db.query(
      `INSERT INTO staging.flat_sales
         (org_id, order_ref, ordered_on, customer_name, customer_email,
          customer_city, product_cell, quantity_cell, unit_price_cell, category_name)
       VALUES
         ($1, 'B-001', '2026-03-10', 'Zainab Raza', 'zainab@spiceworld.example',
          'Lahore', 'Cardamom Box', '4', '35.00', 'Spices'),
         ($1, 'B-002', '2026-05-20', 'Zainab Raza', 'zainab@spiceworld.example',
          'Lahore', 'Cardamom Box', '6', '35.00', 'Spices')`,
      [orgId],
    );

    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await db.close();
  }
}

/** Removes every business row for one company, leaving other companies alone. */
export async function clearCompany(orgId: string): Promise<void> {
  const db = new RequestDatabase(env.TEST_DATABASE_URL, false);

  try {
    await db.query("BEGIN");
    await db.query("RESET ROLE");
    await db.query("DELETE FROM staging.flat_sales WHERE org_id = $1", [orgId]);
    await db.query("DELETE FROM public.order_submissions WHERE org_id = $1", [orgId]);
    await db.query("DELETE FROM public.order_items WHERE org_id = $1", [orgId]);
    await db.query("DELETE FROM public.orders WHERE org_id = $1", [orgId]);
    await db.query("DELETE FROM public.products WHERE org_id = $1", [orgId]);
    await db.query("DELETE FROM public.categories WHERE org_id = $1", [orgId]);
    await db.query("DELETE FROM public.customers WHERE org_id = $1", [orgId]);
    await db.query("DELETE FROM public.companies WHERE org_id = $1", [orgId]);
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await db.close();
  }
}
