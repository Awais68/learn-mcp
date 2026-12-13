-- The production connector must be able to log in without bypassing RLS.
-- Tests create this role as NOLOGIN, so production login setup belongs here.
ALTER ROLE stockroom_connector LOGIN NOBYPASSRLS;

GRANT USAGE ON SCHEMA public TO stockroom_connector;

-- Grant only the DML needed by the six public business tables. In particular,
-- do not grant TRUNCATE or broad privileges on every table in the schema.
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.companies,
            public.customers,
            public.categories,
            public.products,
            public.orders,
            public.order_items
  TO stockroom_connector;

GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO stockroom_connector;
