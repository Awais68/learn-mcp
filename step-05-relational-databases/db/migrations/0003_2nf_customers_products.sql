-- 2NF: customer and product facts depend on their own key, not on the
-- order line. `DISTINCT ON` picks the latest copy, because the flat import
-- wrote a new city or price on the newest row rather than correcting the old
-- ones. Those contradictions are the update anomaly `compare_designs` reports.
CREATE TABLE staging.customers_2nf (
  org_id text NOT NULL,
  customer_email text NOT NULL,
  customer_name text NOT NULL,
  customer_city text NOT NULL,
  PRIMARY KEY (org_id, customer_email)
);

INSERT INTO staging.customers_2nf
  (org_id, customer_email, customer_name, customer_city)
SELECT DISTINCT ON (org_id, lower(customer_email))
  org_id,
  lower(customer_email),
  customer_name,
  customer_city
FROM staging.flat_sales_1nf
ORDER BY org_id, lower(customer_email), ordered_on DESC, source_row_id DESC;

CREATE TABLE staging.products_2nf (
  org_id text NOT NULL,
  product_name text NOT NULL,
  category_name text NOT NULL,
  unit_price numeric(12,2) NOT NULL,
  PRIMARY KEY (org_id, product_name)
);

INSERT INTO staging.products_2nf
  (org_id, product_name, category_name, unit_price)
SELECT DISTINCT ON (org_id, lower(product_name))
  org_id,
  lower(product_name),
  category_name,
  unit_price
FROM staging.flat_sales_1nf
ORDER BY org_id, lower(product_name), ordered_on DESC, source_row_id DESC;

CREATE TABLE staging.order_lines_2nf (
  line_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id text NOT NULL,
  order_ref text NOT NULL,
  ordered_on date NOT NULL,
  customer_email text NOT NULL,
  product_name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  source_row_id bigint NOT NULL
);

INSERT INTO staging.order_lines_2nf
  (org_id, order_ref, ordered_on, customer_email, product_name, quantity,
   unit_price, source_row_id)
SELECT
  org_id,
  order_ref,
  ordered_on,
  lower(customer_email),
  lower(product_name),
  quantity,
  unit_price,
  source_row_id
FROM staging.flat_sales_1nf;
