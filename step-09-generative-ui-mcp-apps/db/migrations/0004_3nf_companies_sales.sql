-- 3NF rule: every non-key fact depends on the key, the whole key and nothing
-- but the key. category_name depends on category_id, so categories are split
-- out; products keep category_id. unit_price on order_items is an intentional
-- copy: it is the agreed price at sale time, while products.list_price can
-- change later without rewriting historical revenue.
CREATE TABLE public.companies (
  org_id text PRIMARY KEY,
  name text NOT NULL CHECK (btrim(name) <> ''),
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.companies (org_id, name)
VALUES ('org_demo_stockroom', 'Stockroom Demo Co');

CREATE TABLE public.customers (
  org_id text NOT NULL REFERENCES public.companies (org_id),
  customer_id text NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  email text NOT NULL CHECK (btrim(email) <> ''),
  city text NOT NULL CHECK (btrim(city) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, customer_id)
);
CREATE UNIQUE INDEX customers_org_lower_email_uidx
  ON public.customers (org_id, lower(email));

CREATE TABLE public.categories (
  org_id text NOT NULL REFERENCES public.companies (org_id),
  category_id text NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  PRIMARY KEY (org_id, category_id),
  UNIQUE (org_id, name)
);

CREATE TABLE public.products (
  org_id text NOT NULL REFERENCES public.companies (org_id),
  product_id text NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  category_id text NOT NULL,
  list_price numeric(12,2) NOT NULL CHECK (list_price >= 0),
  PRIMARY KEY (org_id, product_id),
  UNIQUE (org_id, name),
  FOREIGN KEY (org_id, category_id)
    REFERENCES public.categories (org_id, category_id)
);

CREATE TABLE public.orders (
  org_id text NOT NULL REFERENCES public.companies (org_id),
  order_id text NOT NULL,
  order_ref text NOT NULL,
  customer_id text NOT NULL,
  ordered_on date NOT NULL,
  status text NOT NULL DEFAULT 'paid'
    CHECK (status IN ('paid', 'shipped', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, order_id),
  UNIQUE (org_id, order_ref),
  FOREIGN KEY (org_id, customer_id)
    REFERENCES public.customers (org_id, customer_id)
);

CREATE TABLE public.order_items (
  org_id text NOT NULL,
  order_id text NOT NULL,
  order_line_no integer NOT NULL CHECK (order_line_no > 0),
  product_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_id, order_line_no),
  UNIQUE (org_id, order_id, product_id),
  FOREIGN KEY (org_id, order_id)
    REFERENCES public.orders (org_id, order_id),
  FOREIGN KEY (org_id, product_id)
    REFERENCES public.products (org_id, product_id)
);

-- Staging remains available for the comparison exercise, but it is company data too.
ALTER TABLE staging.flat_sales
  ADD CONSTRAINT flat_sales_company_fk FOREIGN KEY (org_id)
  REFERENCES public.companies (org_id);
ALTER TABLE staging.flat_sales_1nf
  ADD CONSTRAINT flat_sales_1nf_company_fk FOREIGN KEY (org_id)
  REFERENCES public.companies (org_id);
ALTER TABLE staging.customers_2nf
  ADD CONSTRAINT customers_2nf_company_fk FOREIGN KEY (org_id)
  REFERENCES public.companies (org_id);
ALTER TABLE staging.products_2nf
  ADD CONSTRAINT products_2nf_company_fk FOREIGN KEY (org_id)
  REFERENCES public.companies (org_id);
ALTER TABLE staging.orders_2nf
  ADD CONSTRAINT orders_2nf_company_fk FOREIGN KEY (org_id)
  REFERENCES public.companies (org_id);
ALTER TABLE staging.order_lines_2nf
  ADD CONSTRAINT order_lines_2nf_company_fk FOREIGN KEY (org_id)
  REFERENCES public.companies (org_id);

CREATE INDEX customers_city_idx ON public.customers (org_id, city);
CREATE INDEX products_category_idx ON public.products (org_id, category_id);
CREATE INDEX orders_customer_idx ON public.orders (org_id, customer_id);
CREATE INDEX orders_date_idx ON public.orders (org_id, ordered_on);
CREATE INDEX order_items_product_idx ON public.order_items (org_id, product_id);
