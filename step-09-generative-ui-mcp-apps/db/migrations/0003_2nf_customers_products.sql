-- 2NF rule: each non-key fact must depend on the whole key. In a line keyed
-- by (org_id, order_ref, product_name), customer and date describe only the
-- order; customer name/email/city describe only the customer; category and
-- list price describe only the product. Split those facts into own-key tables.
-- Rules for planted conflicts: emails compare lower-case; Atlas Widgets is
-- the canonical Atlas Widget; customer city is from the latest order; category
-- labels are trimmed and title-cased. A product's list price is the latest
-- observed price; each line keeps its actual sale price.
CREATE TABLE staging.customers_2nf (
  org_id text NOT NULL,
  customer_email text NOT NULL,
  customer_name text NOT NULL,
  customer_city text NOT NULL,
  PRIMARY KEY (org_id, customer_email)
);

INSERT INTO staging.customers_2nf
SELECT DISTINCT ON (org_id, lower(customer_email))
       org_id, lower(btrim(customer_email)), customer_name, customer_city
  FROM staging.flat_sales_1nf
 ORDER BY org_id, lower(customer_email), ordered_on DESC, source_row_id DESC;

CREATE TABLE staging.products_2nf (
  org_id text NOT NULL,
  product_name text NOT NULL,
  category_name text NOT NULL,
  list_price numeric(12,2) NOT NULL CHECK (list_price >= 0),
  PRIMARY KEY (org_id, product_name)
);

INSERT INTO staging.products_2nf
SELECT DISTINCT ON (org_id, canonical_name)
       org_id, canonical_name, initcap(btrim(category_name)), unit_price
  FROM (
    SELECT *, CASE lower(btrim(product_name))
                WHEN 'atlas widgets' THEN 'Atlas Widget'
                ELSE btrim(product_name)
              END AS canonical_name
      FROM staging.flat_sales_1nf
  ) AS normalized
 ORDER BY org_id, canonical_name, ordered_on DESC, source_row_id DESC;

CREATE TABLE staging.orders_2nf (
  org_id text NOT NULL,
  order_ref text NOT NULL,
  ordered_on date NOT NULL,
  customer_email text NOT NULL,
  PRIMARY KEY (org_id, order_ref)
);

INSERT INTO staging.orders_2nf
SELECT DISTINCT ON (org_id, order_ref)
       org_id, order_ref, ordered_on, lower(btrim(customer_email))
  FROM staging.flat_sales_1nf
 ORDER BY org_id, order_ref, source_row_id;

CREATE TABLE staging.order_lines_2nf (
  org_id text NOT NULL,
  order_ref text NOT NULL,
  product_name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  source_row_id bigint NOT NULL
);

INSERT INTO staging.order_lines_2nf
SELECT org_id, order_ref,
       CASE lower(btrim(product_name)) WHEN 'atlas widgets' THEN 'Atlas Widget'
            ELSE btrim(product_name) END,
       quantity, unit_price, source_row_id
  FROM staging.flat_sales_1nf;
