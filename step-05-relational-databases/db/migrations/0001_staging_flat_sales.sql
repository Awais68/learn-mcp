-- The data as it arrived: one row per order, with several products packed
-- into one cell and customer facts repeated on every order. This is the
-- "before" picture the normalization migrations clean up.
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

INSERT INTO staging.flat_sales
  (org_id, order_ref, ordered_on, customer_name, customer_email, customer_city,
   product_cell, quantity_cell, unit_price_cell, category_name)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'SO-1001', '2025-01-12', 'Amina Khan', 'amina@karachifoods.example', 'Karachi', 'Atlas Widget', '3', '19.99', 'Hardware'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1002', '2025-01-20', 'Bilal Ahmed', 'bilal@lahoremart.example', 'Lahore', 'Nova Lamp', '2', '45.00', 'Lighting'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1003', '2025-02-03', 'Chen Wei', 'chen@chentraders.example', 'Karachi', 'Eco Box', '20', '3.25', 'Packaging'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1004', '2025-02-14', 'Amina Khan', 'amina@karachifoods.example', 'Karachi', 'Atlas Widget, Orbit Gadget', '2, 1', '19.99, 24.50', 'Hardware'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1005', '2025-03-05', 'Diego Ruiz', 'diego@diegosupply.example', 'Islamabad', 'Pulse Meter', '1', '89.00', 'Hardware'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1006', '2025-03-18', 'Elif Demir', 'elif@elifretail.example', 'Lahore', 'Glow Strip', '4', '15.40', 'Lighting'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1007', '2025-04-02', 'Farah Noor', 'farah@farahstores.example', 'Karachi', 'Grip Set', '2', '12.75', 'Tools'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1007', '2025-04-02', 'Farah Noor', 'farah@farahstores.example', 'Karachi', 'Grip Set', '2', '12.75', 'Tools'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1008', '2025-04-21', 'Amina Khan', 'amina@karachifoods.example', 'Lahore', 'Eco Box', '10', '3.25', 'Packaging'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1009', '2025-05-10', 'Bilal Ahmed', 'bilal@lahoremart.example', 'Lahore', 'Rail Bracket', '6', '9.99', 'Hardware'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1010', '2025-05-25', 'Chen Wei', 'chen@chentraders.example', 'Karachi', 'Atlas Widget', '1', '21.50', 'Tools'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1011', '2025-06-08', 'Diego Ruiz', 'diego@diegosupply.example', 'Islamabad', 'Seal Roll', '12', '7.10', 'Packaging'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1012', '2025-06-19', 'Elif Demir', 'elif@elifretail.example', 'Lahore', 'Orbit Gadget', '3', '24.50', 'Hardware'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1013', '2025-07-04', 'Farah Noor', 'farah@farahstores.example', 'Karachi', 'Nova Lamp', '1', '45.00', 'Lighting'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1014', '2025-07-22', 'Amina Khan', 'amina@karachifoods.example', 'Karachi', 'Torque Kit', '2', '54.00', 'Tools'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1015', '2025-08-09', 'Bilal Ahmed', 'bilal@lahoremart.example', 'Lahore', 'Glow Strip, Eco Box', '5, 10', '15.40, 3.25', 'Lighting'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1016', '2025-08-27', 'Chen Wei', 'chen@chentraders.example', 'Karachi', 'Pulse Meter', '2', '89.00', 'Hardware'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1017', '2025-09-14', 'Diego Ruiz', 'diego@diegosupply.example', 'Islamabad', 'Atlas Widget', '4', '21.50', 'Tools'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1018', '2025-10-01', 'Elif Demir', 'elif@elifretail.example', 'Lahore', 'Grip Set', '3', '12.75', 'Tools'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1019', '2025-10-23', 'Farah Noor', 'farah@farahstores.example', 'Karachi', 'Rail Bracket', '10', '9.99', 'Hardware'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1020', '2025-11-11', 'Amina Khan', 'amina@karachifoods.example', 'Karachi', 'Nova Lamp', '2', '45.00', 'Lighting'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1021', '2025-12-02', 'Bilal Ahmed', 'bilal@lahoremart.example', 'Lahore', 'Pulse Meter', '1', '89.00', 'Hardware'),
  ('00000000-0000-0000-0000-000000000001', 'SO-1022', '2025-12-16', 'Gita Store', 'gita@gitastore.example', 'Multan', 'Eco Box', '5', '3.25', 'Packaging');
