https://learn-mcp-step-05.asnexatechnologies.workers.dev/mcp

## What I built

I moved Stockroom's sample sales from a flat spreadsheet into company-scoped Postgres tables. I kept the flat rows so I can compare the original design with the normalized one.

## Normalization walkthrough

### First normal form (1NF)

Rule: each cell has one value, and each row represents one item.

The columns `product_cell`, `quantity_cell` and `unit_price_cell` break the rule. Five rows have comma-separated values. [0002_1nf_order_lines.sql](db/migrations/0002_1nf_order_lines.sql) splits each value by position into `staging.flat_sales_1nf`.

Before: `SO-1201 | Cola Crate, Mango Juice Case | 2, 1 | 22.00, 28.50`.

After: `SO-1201 | Cola Crate | 2 | 22.00`; and `SO-1201 | Mango Juice Case | 1 | 28.50`.

### Second normal form (2NF)

Rule: every non-key fact depends on the whole key, not just part of it.

For an order line identified by company, order and product, `ordered_on` and customer details depend on the order or customer. `category_name` and `list_price` depend on the product. [0003_2nf_customers_products.sql](db/migrations/0003_2nf_customers_products.sql) creates customer, order, product and line tables for those facts.

Before: each `SO-1201` line repeats `2026-06-15`, Gita Store's email and city, and the product category.

After: `staging.orders_2nf` stores the date and customer email once; `staging.customers_2nf` stores customer facts; `staging.products_2nf` stores product facts; `staging.order_lines_2nf` stores quantity and sale price.

### Third normal form (3NF)

Rule: non-key facts depend on the key, the whole key and nothing but the key.

In the product data, `category_name` determines category details, so it does not belong in the product row. [0004_3nf_companies_sales.sql](db/migrations/0004_3nf_companies_sales.sql) creates `companies`, `customers`, `categories`, `products`, `orders` and `order_items`. [0005_demo_company_seed.sql](db/migrations/0005_demo_company_seed.sql) loads the demo company.

Before: `Atlas Widget | Hardware` repeats the category name for each product.

After: `products` stores `category_id`; `categories` stores `Hardware` once.

## Decisions

- All demo rows use `org_demo_stockroom`, the staging constant.
- Every business key includes `org_id`. Foreign keys include it too, so one company cannot reference another company's row.
- Customer email is compared in lower case. Amina Khan's city is taken from her latest order. `Atlas Widgets` maps to `Atlas Widget`. Category names are trimmed and title-cased. A product's latest observed price becomes its list price.
- IDs are stable text within a company: normalized email, category name, product name and order reference. The seed changes only `org_id` when copying rows.
- `order_items.unit_price` is a copy on purpose. It records the price agreed at the time of sale. A later change to `products.list_price` must not rewrite old revenue.
- Money uses `numeric(12,2)`. Required values are `NOT NULL`; prices and quantities have `CHECK` constraints; natural names and emails have company-scoped `UNIQUE` constraints.

### Verification queries and expected output

Run these from the step folder against the migrated dev branch. The sample is deterministic.

```sql
SELECT 'flat_sales_1nf' AS table_name, count(*) FROM staging.flat_sales_1nf
UNION ALL SELECT 'customers', count(*) FROM public.customers WHERE org_id='org_demo_stockroom'
UNION ALL SELECT 'categories', count(*) FROM public.categories WHERE org_id='org_demo_stockroom'
UNION ALL SELECT 'products', count(*) FROM public.products WHERE org_id='org_demo_stockroom'
UNION ALL SELECT 'orders', count(*) FROM public.orders WHERE org_id='org_demo_stockroom'
UNION ALL SELECT 'order_items', count(*) FROM public.order_items WHERE org_id='org_demo_stockroom';
```

Expected counts: `flat_sales_1nf 492`, `customers 40`, `categories 6`, `products 25`, `orders 126`, `order_items 491`.

```sql
SELECT
  (SELECT sum(quantity * unit_price) FROM staging.flat_sales_1nf WHERE org_id='org_demo_stockroom') AS one_nf_revenue,
  (SELECT sum(quantity * unit_price) FROM public.order_items WHERE org_id='org_demo_stockroom') AS final_revenue;
```

Expected output: both columns are `73924.57`.

```sql
SELECT count(*) AS orphan_order_items
FROM public.order_items i
LEFT JOIN public.orders o USING (org_id, order_id)
LEFT JOIN public.products p USING (org_id, product_id)
WHERE o.order_id IS NULL OR p.product_id IS NULL;
```

Expected output: `0`.

These constraint checks each run in their own transaction. The insert must fail; `ROLLBACK` leaves the database unchanged. For the cross-company check, create the temporary company and product first in that transaction, then try to use that product under the demo `org_id`.

```sql
BEGIN;
INSERT INTO public.order_items (org_id, order_id, order_line_no, product_id, quantity, unit_price)
VALUES ('org_demo_stockroom', 'SO-1001', 99, 'probe-product', -3, 1.00);
ROLLBACK;

BEGIN;
INSERT INTO public.companies (org_id, name) VALUES ('org_probe', 'Probe');
INSERT INTO public.categories (org_id, category_id, name) VALUES ('org_probe', 'probe', 'Probe');
INSERT INTO public.products (org_id, product_id, name, category_id, list_price)
VALUES ('org_probe', 'probe-product', 'Probe', 'probe', 1.00);
INSERT INTO public.order_items (org_id, order_id, order_line_no, product_id, quantity, unit_price)
VALUES ('org_demo_stockroom', 'SO-1001', 99, 'probe-product', 1, 1.00);
ROLLBACK;

BEGIN;
INSERT INTO public.customers (org_id, customer_id, name, email, city)
VALUES ('org_demo_stockroom', 'probe-customer', 'Probe', 'AMINA@KARACHIFOODS.EXAMPLE', 'Karachi');
ROLLBACK;
```

The first fails `CHECK (quantity > 0)`, the second fails the composite product foreign key, and the third fails `UNIQUE (org_id, lower(email))`.

## Entity relationship diagram

```mermaid
erDiagram
  companies ||--o{ customers : owns
  companies ||--o{ categories : owns
  companies ||--o{ products : owns
  companies ||--o{ orders : owns
  customers ||--o{ orders : places
  categories ||--o{ products : groups
  orders ||--|{ order_items : contains
  products ||--o{ order_items : sold_as
  companies {
    text org_id PK
    text name
  }
  customers {
    text org_id PK,FK
    text customer_id PK
    text email UK
    text name
    text city
  }
  categories {
    text org_id PK,FK
    text category_id PK
    text name UK
  }
  products {
    text org_id PK,FK
    text product_id PK
    text category_id FK
    text name UK
    numeric list_price
  }
  orders {
    text org_id PK,FK
    text order_id PK
    text customer_id FK
    date ordered_on
  }
  order_items {
    text org_id PK,FK
    text order_id PK,FK
    int order_line_no PK
    text product_id FK
    int quantity
    numeric unit_price
  }
```

## How to run

From this folder, install packages with `npm install`. Set `DATABASE_URL` in `.dev.vars` to the step-05-dev branch. Apply and check migrations with `npm run db:migrate` and `npm run db:status`; run migration twice to confirm the second run applies nothing. Copy your own organization ID from Better Auth D1 with this read-only query (replace the email):

```sh
npx cf d1 execute learn-mcp-step-05-auth --remote --command "SELECT o.id AS org_id, o.name FROM organization o JOIN member m ON m.organizationId = o.id JOIN user u ON u.id = m.userId WHERE lower(u.email) = lower('you@example.com') ORDER BY o.name;"
```

These names match the committed auth migration: `organization.id`, `member.organizationId`, `member.userId`, and `user.email`. Copy the demo rows with `npm run seed:my-company -- --org-id <id> --env-file .dev.vars`. Run `npm test`, then start the server with `npm run dev`.

## Done when

Every test passes, the three sales tools answer from the signed-in company's normalized data only, the compare_designs tool shows the flat table's anomalies, and the migrations run cleanly on a fresh Neon branch.

## Reflection

The biggest lesson was that tenant isolation has to live in the data model, not just in the tool code. Every table carries org_id inside its composite keys and foreign keys, so even a buggy query cannot join one company's orders to another company's customers. The org_id always comes from the verified session, never from tool input, so a model cannot ask for another company's data. Normalizing the flat sales file from 1NF to 3NF also showed me why order_items keeps its own unit_price: later price changes must not rewrite past revenue, and the 1NF and final revenue totals both match at 73,924.57. If I did it again, I would write a seed script keyed by organization ID from day one. I wasted time running it with an email address instead of an org ID, and the connector returned no data until I seeded the right org.