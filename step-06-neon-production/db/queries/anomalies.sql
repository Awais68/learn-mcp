-- Anomalies in the flat sales spreadsheet, for NOTES.md.
-- This is a query file, not a migration. Run it from
-- step-05-relational-databases with:
--
--   psql "$DATABASE_URL" -f db/queries/anomalies.sql
--
-- The planted problems first, then one update, insert and delete anomaly.
-- Each demonstration runs inside BEGIN ... ROLLBACK, so the table is
-- unchanged when the file finishes. The last query prints the row count so
-- it can be compared with the first.

\set ON_ERROR_STOP on
\pset pager off

\echo '=== Row count before any demonstration ==='
SELECT COUNT(*) AS flat_sales_rows FROM staging.flat_sales;

\echo '=== Planted 1: one customer, two cities (Amina Khan) ==='
SELECT customer_name,
       array_agg(DISTINCT customer_city ORDER BY customer_city) AS cities,
       COUNT(*) AS rows
  FROM staging.flat_sales
 WHERE lower(customer_email) = 'amina@karachifoods.example'
 GROUP BY customer_name;

\echo '=== Planted 2: one product spelled two ways ==='
SELECT product_cell, COUNT(*) AS rows
  FROM staging.flat_sales
 WHERE product_cell IN ('Atlas Widget', 'Atlas Widgets')
 GROUP BY product_cell
 ORDER BY product_cell;

\echo '=== Planted 3: one product with two unit prices ==='
SELECT product_cell,
       array_agg(DISTINCT unit_price_cell ORDER BY unit_price_cell) AS prices,
       COUNT(*) AS rows
  FROM staging.flat_sales
 WHERE product_cell = 'Nova Lamp'
 GROUP BY product_cell;

\echo '=== Planted 4: one category written in two cases ==='
SELECT category_name, COUNT(*) AS rows
  FROM staging.flat_sales
 WHERE lower(category_name) = 'beverages'
 GROUP BY category_name
 ORDER BY category_name;

\echo '=== Planted 5: one email differing only by letter case ==='
SELECT customer_name,
       array_agg(DISTINCT customer_email ORDER BY customer_email) AS emails,
       COUNT(*) AS rows
  FROM staging.flat_sales
 WHERE lower(customer_email) = 'bilal@lahoremart.example'
 GROUP BY customer_name;

\echo '=== Planted 6: repeating groups (several products in one cell) ==='
SELECT row_id, order_ref, product_cell, quantity_cell, unit_price_cell
  FROM staging.flat_sales
 WHERE product_cell LIKE '%,%'
 ORDER BY row_id;

\echo '=== Planted extra: a duplicated order line ==='
SELECT order_ref, product_cell, COUNT(*) AS copies
  FROM staging.flat_sales
 GROUP BY order_ref, product_cell
HAVING COUNT(*) > 1
 ORDER BY order_ref, product_cell;

\echo '=== Anomaly 1: update - changing one copy leaves another city ==='
BEGIN;

SELECT array_agg(DISTINCT customer_city ORDER BY customer_city) AS cities_before
  FROM staging.flat_sales
 WHERE lower(customer_email) = 'bilal@lahoremart.example';

UPDATE staging.flat_sales
   SET customer_city = 'Islamabad'
 WHERE row_id = (
   SELECT MIN(row_id)
     FROM staging.flat_sales
    WHERE lower(customer_email) = 'bilal@lahoremart.example'
      AND order_ref = 'SO-1041'
 );

SELECT array_agg(DISTINCT customer_city ORDER BY customer_city) AS cities_after
  FROM staging.flat_sales
 WHERE lower(customer_email) = 'bilal@lahoremart.example';

ROLLBACK;

\echo '=== Anomaly 2: insert - a new product needs a fake order ==='
BEGIN;

SELECT COUNT(*) AS new_product_rows_before
  FROM staging.flat_sales
 WHERE product_cell = 'Sparkling Lime';

-- There is no product table, so the only way to record the new product is to
-- invent an order line for it, with a placeholder customer and quantity zero.
INSERT INTO staging.flat_sales
  (org_id, order_ref, ordered_on, customer_name, customer_email,
   customer_city, product_cell, quantity_cell, unit_price_cell, category_name)
VALUES
  ('org_demo_stockroom', 'SO-1400', DATE '2026-11-29',
   'New product placeholder', 'placeholder@stockroom.example', 'Karachi',
   'Sparkling Lime', '0', '0.00', 'Beverages');

SELECT order_ref, customer_name, product_cell, quantity_cell, unit_price_cell
  FROM staging.flat_sales
 WHERE product_cell = 'Sparkling Lime';

ROLLBACK;

\echo '=== Anomaly 3: delete - the only line for a product ==='
BEGIN;

SELECT product_cell, category_name, unit_price_cell, COUNT(*) AS rows_before
  FROM staging.flat_sales
 WHERE product_cell = 'Air Freshener'
 GROUP BY product_cell, category_name, unit_price_cell;

DELETE FROM staging.flat_sales
 WHERE product_cell = 'Air Freshener';

SELECT COUNT(*) AS rows_after
  FROM staging.flat_sales
 WHERE product_cell = 'Air Freshener';

ROLLBACK;

\echo '=== Row count after the demonstrations (must equal the first count) ==='
SELECT COUNT(*) AS flat_sales_rows FROM staging.flat_sales;
