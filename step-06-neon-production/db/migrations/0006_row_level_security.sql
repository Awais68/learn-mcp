-- Row-level security on every business table.
--
-- The connector role (stockroom_connector) has NOBYPASSRLS, so these policies
-- are enforced on every query it runs. The owner role (neondb_owner) can still
-- bypass for migrations and seeding.
--
-- Each policy checks current_setting('app.tenant_id', true), which the
-- forTenant helper sets at the start of every transaction. The second argument
-- (true) means "return empty string if missing" rather than throwing, so a
-- query without a tenant context sees no rows instead of crashing.

-- Companies: a company can only see itself
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companies FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.companies
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- Customers
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.customers
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- Categories
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.categories
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- Products
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.products
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- Orders
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.orders
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- Order items
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.order_items
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- Staging tables (compare_designs reads these)
ALTER TABLE staging.flat_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.flat_sales FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staging.flat_sales
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE staging.flat_sales_1nf ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.flat_sales_1nf FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staging.flat_sales_1nf
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE staging.customers_2nf ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.customers_2nf FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staging.customers_2nf
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE staging.products_2nf ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.products_2nf FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staging.products_2nf
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE staging.orders_2nf ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.orders_2nf FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staging.orders_2nf
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE staging.order_lines_2nf ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.order_lines_2nf FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON staging.order_lines_2nf
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
