-- Load the normalized tables from the staging steps, for one demo company.
-- This is a migration, not a script, so a fresh database reaches the same
-- state every time and the checksums guard it afterwards.
INSERT INTO public.companies (org_id, name)
VALUES ('00000000-0000-0000-0000-000000000001', 'Stockroom Demo Co');

INSERT INTO public.customers (org_id, name, email, city)
SELECT org_id, customer_name, customer_email, customer_city
FROM staging.customers_2nf;

INSERT INTO public.categories (org_id, name)
SELECT DISTINCT org_id, category_name
FROM staging.products_2nf;

INSERT INTO public.products (org_id, name, category_id, unit_price)
SELECT p.org_id, p.product_name, c.category_id, p.unit_price
FROM staging.products_2nf p
JOIN public.categories c
  ON c.org_id = p.org_id AND c.name = p.category_name;

INSERT INTO public.orders
  (org_id, order_ref, customer_id, ordered_on, status)
SELECT DISTINCT
  l.org_id,
  l.order_ref,
  c.customer_id,
  l.ordered_on,
  'paid'
FROM staging.order_lines_2nf l
JOIN public.customers c
  ON c.org_id = l.org_id AND c.email = l.customer_email;

INSERT INTO public.order_items
  (org_id, order_id, order_line_no, product_id, quantity, unit_price)
SELECT
  l.org_id,
  o.order_id,
  row_number() OVER (
    PARTITION BY l.org_id, o.order_id ORDER BY l.product_name
  )::int,
  p.product_id,
  SUM(l.quantity)::int,
  MAX(l.unit_price)
FROM staging.order_lines_2nf l
JOIN public.orders o
  ON o.org_id = l.org_id AND o.order_ref = l.order_ref
JOIN public.products p
  ON p.org_id = l.org_id AND p.name = l.product_name
GROUP BY l.org_id, o.order_id, l.product_name, p.product_id;

UPDATE public.orders
SET status = 'shipped'
WHERE org_id = '00000000-0000-0000-0000-000000000001'
  AND order_ref IN ('SO-1002', 'SO-1016');
