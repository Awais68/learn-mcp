-- 1NF: one product per row. The comma-separated cells are split with
-- `string_to_array`, and the matching quantity and price are taken by
-- position. A missing second value falls back to the first, so a row that
-- lists one quantity for two products still loads.
CREATE TABLE staging.flat_sales_1nf (
  line_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id text NOT NULL,
  order_ref text NOT NULL,
  ordered_on date NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_city text NOT NULL,
  product_name text NOT NULL,
  category_name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  source_row_id bigint NOT NULL
);

INSERT INTO staging.flat_sales_1nf
  (org_id, order_ref, ordered_on, customer_name, customer_email, customer_city,
   product_name, category_name, quantity, unit_price, source_row_id)
SELECT
  f.org_id,
  f.order_ref,
  f.ordered_on,
  f.customer_name,
  lower(f.customer_email),
  f.customer_city,
  btrim(p.product_name),
  f.category_name,
  COALESCE(
    NULLIF(btrim(split_part(f.quantity_cell, ',', p.ord::int)), '')::int,
    NULLIF(btrim(split_part(f.quantity_cell, ',', 1)), '')::int,
    1
  ),
  COALESCE(
    NULLIF(btrim(split_part(f.unit_price_cell, ',', p.ord::int)), '')::numeric(12,2),
    NULLIF(btrim(split_part(f.unit_price_cell, ',', 1)), '')::numeric(12,2),
    0
  ),
  f.row_id
FROM staging.flat_sales f
CROSS JOIN LATERAL unnest(string_to_array(f.product_cell, ','))
  WITH ORDINALITY AS p(product_name, ord);

CREATE INDEX flat_sales_1nf_order_idx
  ON staging.flat_sales_1nf (org_id, order_ref, product_name);
