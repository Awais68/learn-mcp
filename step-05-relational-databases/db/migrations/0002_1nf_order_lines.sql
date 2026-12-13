-- 1NF rule: one value in each cell and one product on each row.
-- product_cell, quantity_cell and unit_price_cell contain repeating groups.
-- Position keeps each product paired with its quantity and sale price.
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
SELECT f.org_id, f.order_ref, f.ordered_on, f.customer_name,
       lower(btrim(f.customer_email)), f.customer_city,
       btrim(p.value), btrim(f.category_name),
       btrim(q.value)::integer, btrim(v.value)::numeric(12,2), f.row_id
  FROM staging.flat_sales AS f
 CROSS JOIN LATERAL unnest(string_to_array(f.product_cell, ','))
       WITH ORDINALITY AS p(value, pos)
 CROSS JOIN LATERAL unnest(string_to_array(f.quantity_cell, ','))
       WITH ORDINALITY AS q(value, pos)
 CROSS JOIN LATERAL unnest(string_to_array(f.unit_price_cell, ','))
       WITH ORDINALITY AS v(value, pos)
 WHERE p.pos = q.pos AND p.pos = v.pos;

CREATE INDEX flat_sales_1nf_order_idx
  ON staging.flat_sales_1nf (org_id, order_ref, product_name);
