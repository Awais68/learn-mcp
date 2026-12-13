-- Populate the final schema for the fixed demo company. IDs are stable values
-- within a company (email, category, product name and order reference), so a
-- seed copies identifiers unchanged and changes only org_id.
INSERT INTO public.customers (org_id, customer_id, name, email, city)
SELECT org_id, customer_email, customer_name, customer_email, customer_city
  FROM staging.customers_2nf;

INSERT INTO public.categories (org_id, category_id, name)
SELECT DISTINCT org_id, category_name, category_name
  FROM staging.products_2nf;

INSERT INTO public.products (org_id, product_id, name, category_id, list_price)
SELECT p.org_id, p.product_name, p.product_name, p.category_name, p.list_price
  FROM staging.products_2nf p;

INSERT INTO public.orders (org_id, order_id, order_ref, customer_id, ordered_on, status)
SELECT o.org_id, o.order_ref, o.order_ref, o.customer_email,
       o.ordered_on,
       CASE WHEN o.order_ref IN ('SO-1002', 'SO-1016') THEN 'shipped' ELSE 'paid' END
  FROM staging.orders_2nf o;

INSERT INTO public.order_items
  (org_id, order_id, order_line_no, product_id, quantity, unit_price)
SELECT l.org_id, l.order_ref,
       row_number() OVER (
         PARTITION BY l.org_id, l.order_ref ORDER BY l.product_name
       )::integer,
       l.product_name, sum(l.quantity)::integer,
       (array_agg(l.unit_price ORDER BY l.source_row_id DESC))[1]
  FROM staging.order_lines_2nf l
GROUP BY l.org_id, l.order_ref, l.product_name;
