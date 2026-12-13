-- 3NF: every non-key fact depends on the key, the whole key, and nothing but
-- the key. A product's category is a key to `categories`, not a repeated
-- label; an order line's price is the price at sale, copied on purpose.
CREATE TABLE public.companies (
  org_id text PRIMARY KEY,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.customers (
  org_id text NOT NULL REFERENCES public.companies (org_id),
  customer_id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  city text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, customer_id),
  UNIQUE (org_id, email)
);

CREATE TABLE public.categories (
  org_id text NOT NULL REFERENCES public.companies (org_id),
  category_id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  PRIMARY KEY (org_id, category_id),
  UNIQUE (org_id, name)
);

CREATE TABLE public.products (
  org_id text NOT NULL REFERENCES public.companies (org_id),
  product_id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category_id uuid NOT NULL,
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, product_id),
  UNIQUE (org_id, name),
  FOREIGN KEY (org_id, category_id)
    REFERENCES public.categories (org_id, category_id)
);

CREATE TABLE public.orders (
  org_id text NOT NULL REFERENCES public.companies (org_id),
  order_id uuid NOT NULL DEFAULT gen_random_uuid(),
  order_ref text NOT NULL,
  customer_id uuid NOT NULL,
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
  order_id uuid NOT NULL,
  order_line_no integer NOT NULL CHECK (order_line_no > 0),
  product_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_id, order_line_no),
  UNIQUE (org_id, order_id, product_id),
  FOREIGN KEY (org_id, order_id)
    REFERENCES public.orders (org_id, order_id),
  FOREIGN KEY (org_id, product_id)
    REFERENCES public.products (org_id, product_id)
);

CREATE INDEX customers_city_idx ON public.customers (org_id, city);
CREATE INDEX products_category_idx ON public.products (org_id, category_id);
CREATE INDEX orders_date_idx ON public.orders (org_id, ordered_on);
CREATE INDEX order_items_product_idx ON public.order_items (org_id, product_id);
