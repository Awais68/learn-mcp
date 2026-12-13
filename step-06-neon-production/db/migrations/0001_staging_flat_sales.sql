-- The data as it arrived from Stockroom's customers: a year of sales as a
-- flat spreadsheet, one row per order line. The customer's name, email and
-- city and the product's name, category and price are repeated on every row,
-- and a few rows pack several products into one cell. This is the "before"
-- picture the normalization migrations clean up.
--
-- One company owns every row. The demo company is the single constant
-- 'org_demo_stockroom'. compare_designs scopes both the flat table and the
-- normalized tables to the signed-in company, so the demo rows need an
-- org_id like any real row. A readable demo id is easier to spot in results
-- than a UUID, and it can never collide with a Better Auth organization id
-- (those are UUIDs).
--
-- The data is deterministic: fixed customer and product lists plus fixed
-- arithmetic on generate_series, with no random(). Every fresh branch gets
-- exactly the same rows, so the tests can check exact totals.
--
-- Planted problems (deliberate; db/queries/anomalies.sql shows each one):
--   1. Amina Khan's city differs between her orders (Karachi and Hyderabad).
--   2. Product "Atlas Widget" is also written "Atlas Widgets".
--   3. Product "Nova Lamp" has two unit prices (45.00 and 47.50).
--   4. Category "Beverages" is also written "beverages".
--   5. Bilal Ahmed's email appears in two letter cases.
--   6. Five rows pack several products, quantities and prices into one cell.
--   *  One order line is duplicated, so a flat total double-counts it; the
--      compare_designs tool reports this as its duplicate anomaly.

CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE staging.flat_sales (
  row_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id text NOT NULL,
  order_ref text NOT NULL,
  ordered_on date NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_city text NOT NULL,
  product_cell text NOT NULL,
  quantity_cell text NOT NULL,
  unit_price_cell text NOT NULL,
  category_name text NOT NULL
);

-- The demo company, captured once for this migration. Temporary tables drop
-- with the migration's transaction, so later migrations use the same literal.
CREATE TEMPORARY TABLE demo_company (
  org_id text PRIMARY KEY
) ON COMMIT DROP;

INSERT INTO demo_company (org_id) VALUES ('org_demo_stockroom');

-- Around 40 customers: small distributors and retailers, Stockroom's market.
CREATE TEMPORARY TABLE demo_customers (
  customer_no integer PRIMARY KEY,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_city text NOT NULL
) ON COMMIT DROP;

INSERT INTO demo_customers
  (customer_no, customer_name, customer_email, customer_city)
VALUES
  (1,  'Amina Khan',      'amina@karachifoods.example',   'Karachi'),
  (2,  'Bilal Ahmed',     'bilal@lahoremart.example',     'Lahore'),
  (3,  'Chen Wei',        'chen@chentraders.example',     'Karachi'),
  (4,  'Diego Ruiz',      'diego@diegosupply.example',    'Islamabad'),
  (5,  'Elif Demir',      'elif@elifretail.example',      'Lahore'),
  (6,  'Farah Noor',      'farah@farahstores.example',    'Karachi'),
  (7,  'Gita Store',      'gita@gitastore.example',       'Multan'),
  (8,  'Hamza Foods',     'hamza@hamzafoods.example',     'Faisalabad'),
  (9,  'Ines Retail',     'ines@inesretail.example',      'Rawalpindi'),
  (10, 'Jamil Traders',   'jamil@jamiltraders.example',   'Peshawar'),
  (11, 'Kiran Mart',      'kiran@kiranmart.example',      'Islamabad'),
  (12, 'Laila Distributors', 'laila@lailadist.example',   'Quetta'),
  (13, 'Mehmet Yilmaz',   'mehmet@yilmazsupply.example',  'Hyderabad'),
  (14, 'Nadia Hussain',   'nadia@nadiahussain.example',   'Lahore'),
  (15, 'Omar Farooq',     'omar@omarfoods.example',       'Karachi'),
  (16, 'Priya Sharma',    'priya@priyaretail.example',    'Islamabad'),
  (17, 'Qasim Ali',       'qasim@qasimali.example',       'Multan'),
  (18, 'Rana Traders',    'rana@ranatraders.example',     'Faisalabad'),
  (19, 'Sana Mirza',      'sana@sanamirza.example',       'Rawalpindi'),
  (20, 'Tariq Hussain',   'tariq@tariqhussain.example',   'Peshawar'),
  (21, 'Usman Ghani',     'usman@usmanghani.example',     'Quetta'),
  (22, 'Vera Petrov',     'vera@verapetrov.example',      'Karachi'),
  (23, 'Waqar Younis',    'waqar@waqaryounis.example',    'Lahore'),
  (24, 'Xeniya Retail',   'xeniya@xeniyaretail.example',  'Islamabad'),
  (25, 'Yasmin Ahmed',    'yasmin@yasminahmed.example',   'Multan'),
  (26, 'Zara Wholesale',  'zara@zarawholesale.example',   'Faisalabad'),
  (27, 'Adnan Malik',     'adnan@adnanmalik.example',     'Rawalpindi'),
  (28, 'Bushra Iqbal',    'bushra@bushraiqbal.example',   'Peshawar'),
  (29, 'Carlos Mendez',   'carlos@carlosmendez.example',  'Quetta'),
  (30, 'Dina Saleh',      'dina@dinasaleh.example',       'Karachi'),
  (31, 'Emre Kaya',       'emre@emrekaya.example',        'Lahore'),
  (32, 'Fatima Zahra',    'fatima@fatimazahra.example',   'Islamabad'),
  (33, 'Gulzar Khan',     'gulzar@gulzarkhan.example',    'Multan'),
  (34, 'Hina Riaz',       'hina@hinaraz.example',         'Faisalabad'),
  (35, 'Imran Shah',      'imran@imranshah.example',      'Rawalpindi'),
  (36, 'Junaid Akram',    'junaid@junaidakram.example',   'Peshawar'),
  (37, 'Komal Devi',      'komal@komaldevi.example',      'Quetta'),
  (38, 'Latif Brothers',  'latif@latifbrothers.example',  'Karachi'),
  (39, 'Maryam Tariq',    'maryam@maryamtariq.example',   'Lahore'),
  (40, 'Naveed Alam',     'naveed@naveedalam.example',    'Islamabad');

-- 25 products in 6 categories.
CREATE TEMPORARY TABLE demo_products (
  product_no integer PRIMARY KEY,
  product_name text NOT NULL,
  category_name text NOT NULL,
  base_price numeric(12,2) NOT NULL
) ON COMMIT DROP;

INSERT INTO demo_products (product_no, product_name, category_name, base_price)
VALUES
  (1,  'Atlas Widget',       'Hardware',   19.99),
  (2,  'Orbit Gadget',       'Hardware',   24.50),
  (3,  'Rail Bracket',       'Hardware',    9.99),
  (4,  'Pulse Meter',        'Hardware',   89.00),
  (5,  'Torque Kit',         'Tools',      54.00),
  (6,  'Grip Set',           'Tools',      12.75),
  (7,  'Drill Bit Pack',     'Tools',      18.40),
  (8,  'Safety Goggles',     'Tools',       7.25),
  (9,  'Nova Lamp',          'Lighting',   45.00),
  (10, 'Glow Strip',         'Lighting',   15.40),
  (11, 'Desk Lamp',          'Lighting',   32.00),
  (12, 'Flood Light',        'Lighting',   68.00),
  (13, 'Eco Box',            'Packaging',   3.25),
  (14, 'Seal Roll',          'Packaging',   7.10),
  (15, 'Bubble Wrap',        'Packaging',  11.80),
  (16, 'Shipping Label',     'Packaging',   4.60),
  (17, 'Cola Crate',         'Beverages',  22.00),
  (18, 'Mango Juice Case',   'Beverages',  28.50),
  (19, 'Mineral Water Pack', 'Beverages',   9.75),
  (20, 'Sparkling Lemon',    'Beverages',  13.20),
  (21, 'Dish Soap Pack',     'Household',  16.80),
  (22, 'Laundry Powder',     'Household',  21.40),
  (23, 'Paper Towel Case',   'Household',  27.60),
  (24, 'Trash Bag Roll',     'Household',  12.30),
  (25, 'Air Freshener',      'Household',   8.90);

-- 120 orders, four lines each, spread evenly from 2025-12-01 to 2026-11-30.
-- The date arithmetic is integer and fixed, so the rows never drift.
INSERT INTO staging.flat_sales
  (org_id, order_ref, ordered_on, customer_name, customer_email,
   customer_city, product_cell, quantity_cell, unit_price_cell, category_name)
SELECT
  d.org_id,
  'SO-' || (1000 + o.order_no)::text,
  DATE '2025-12-01' + ((o.order_no - 1) * 364 / 119),
  c.customer_name,
  c.customer_email,
  c.customer_city,
  p.product_name,
  (1 + (((o.order_no * 7) + (l.line_no * 3)) % 12))::text,
  p.base_price::text,
  p.category_name
FROM demo_company d
CROSS JOIN generate_series(1, 120) AS o(order_no)
CROSS JOIN generate_series(1, 4) AS l(line_no)
JOIN demo_customers c
  ON c.customer_no = ((o.order_no - 1) % 39) + 1
JOIN demo_products p
  ON p.product_no = (((o.order_no - 1) * 4 + l.line_no - 1) % 24) + 1
ORDER BY o.order_no, l.line_no;

-- Product 25 and customer 40 each appear on one order line only. The delete
-- demonstration uses them to show that deleting the line deletes every fact
-- about the product (and the customer's only copy of their details).
INSERT INTO staging.flat_sales
  (org_id, order_ref, ordered_on, customer_name, customer_email,
   customer_city, product_cell, quantity_cell, unit_price_cell, category_name)
SELECT
  d.org_id,
  'SO-1300',
  DATE '2026-11-18',
  c.customer_name,
  c.customer_email,
  c.customer_city,
  p.product_name,
  '6',
  p.base_price::text,
  p.category_name
FROM demo_company d
JOIN demo_customers c ON c.customer_no = 40
JOIN demo_products p ON p.product_no = 25;

-- Five rows that hold a repeating group: several products, quantities and
-- prices in one cell. Each row uses products from one category so the flat
-- row still has a single category label, which is exactly the limitation.
INSERT INTO staging.flat_sales
  (org_id, order_ref, ordered_on, customer_name, customer_email,
   customer_city, product_cell, quantity_cell, unit_price_cell, category_name)
SELECT
  d.org_id,
  m.order_ref,
  m.ordered_on,
  m.customer_name,
  m.customer_email,
  m.customer_city,
  m.product_cell,
  m.quantity_cell,
  m.unit_price_cell,
  m.category_name
FROM demo_company d
CROSS JOIN (VALUES
  ('SO-1201', DATE '2026-06-15', 'Gita Store',     'gita@gitastore.example',     'Multan',
   'Cola Crate, Mango Juice Case',    '2, 1',  '22.00, 28.50', 'Beverages'),
  ('SO-1202', DATE '2026-07-04', 'Hamza Foods',    'hamza@hamzafoods.example',   'Faisalabad',
   'Atlas Widget, Orbit Gadget',      '3, 2',  '19.99, 24.50', 'Hardware'),
  ('SO-1203', DATE '2026-08-19', 'Ines Retail',    'ines@inesretail.example',    'Rawalpindi',
   'Eco Box, Seal Roll',             '10, 4',  '3.25, 7.10',   'Packaging'),
  ('SO-1204', DATE '2026-09-27', 'Jamil Traders',  'jamil@jamiltraders.example', 'Peshawar',
   'Grip Set, Drill Bit Pack',       '2, 5',  '12.75, 18.40', 'Tools'),
  ('SO-1205', DATE '2026-10-30', 'Kiran Mart',     'kiran@kiranmart.example',    'Islamabad',
   'Dish Soap Pack, Laundry Powder', '6, 3',  '16.80, 21.40', 'Household')
) AS m(order_ref, ordered_on, customer_name, customer_email, customer_city,
       product_cell, quantity_cell, unit_price_cell, category_name);

-- One duplicated order line. A spreadsheet copy-paste repeats the whole row,
-- so the flat total counts it twice.
INSERT INTO staging.flat_sales
  (org_id, order_ref, ordered_on, customer_name, customer_email,
   customer_city, product_cell, quantity_cell, unit_price_cell, category_name)
SELECT
  f.org_id,
  f.order_ref,
  f.ordered_on,
  f.customer_name,
  f.customer_email,
  f.customer_city,
  f.product_cell,
  f.quantity_cell,
  f.unit_price_cell,
  f.category_name
FROM staging.flat_sales f
JOIN demo_company d ON d.org_id = f.org_id
WHERE f.order_ref = 'SO-1050'
ORDER BY f.row_id
LIMIT 1;

-- Problem 1: one customer's city differs between orders.
UPDATE staging.flat_sales f
   SET customer_city = 'Hyderabad'
  FROM demo_company d
 WHERE f.org_id = d.org_id
   AND f.order_ref = 'SO-1040'
   AND f.customer_email = 'amina@karachifoods.example';

-- Problem 2: one product is spelled two ways.
UPDATE staging.flat_sales f
   SET product_cell = 'Atlas Widgets'
  FROM demo_company d
 WHERE f.org_id = d.org_id
   AND f.order_ref = 'SO-1001'
   AND f.product_cell = 'Atlas Widget';

-- Problem 3: one product has two prices.
UPDATE staging.flat_sales f
   SET unit_price_cell = '47.50'
  FROM demo_company d
 WHERE f.org_id = d.org_id
   AND f.order_ref = 'SO-1003'
   AND f.product_cell = 'Nova Lamp';

-- Problem 4: one category is written in two cases.
UPDATE staging.flat_sales f
   SET category_name = 'beverages'
  FROM demo_company d
 WHERE f.org_id = d.org_id
   AND f.order_ref = 'SO-1005'
   AND f.category_name = 'Beverages';

-- Problem 5: one email differs only by letter case.
UPDATE staging.flat_sales f
   SET customer_email = 'BILAL@LAHOREMART.EXAMPLE'
  FROM demo_company d
 WHERE f.org_id = d.org_id
   AND f.order_ref = 'SO-1002'
   AND f.customer_email = 'bilal@lahoremart.example';
