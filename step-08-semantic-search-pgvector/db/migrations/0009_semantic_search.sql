-- Neon assumptions are unverified: the target branch must permit the vector
-- extension and this migration must run as a role allowed to install it.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE public.documents (
  org_id text NOT NULL REFERENCES public.companies (org_id),
  document_id text NOT NULL,
  title text NOT NULL CHECK (btrim(title) <> ''),
  source text NOT NULL CHECK (btrim(source) <> ''),
  content_hash text NOT NULL CHECK (btrim(content_hash) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, document_id)
);

CREATE TABLE public.chunks (
  org_id text NOT NULL,
  chunk_id text NOT NULL,
  document_id text NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal > 0),
  line_start integer CHECK (line_start > 0),
  line_end integer CHECK (line_end >= line_start),
  content text NOT NULL CHECK (btrim(content) <> ''),
  embedding vector(1024) NOT NULL,
  embedding_model_id text NOT NULL CHECK (btrim(embedding_model_id) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, chunk_id),
  FOREIGN KEY (org_id, document_id)
    REFERENCES public.documents (org_id, document_id)
    ON DELETE CASCADE,
  UNIQUE (org_id, document_id, ordinal)
);

-- public.products already uses (org_id, product_id) as its tenant-scoped key.
ALTER TABLE public.products
  ADD COLUMN description_embedding vector(1024),
  ADD COLUMN description_embedding_model_id text;

-- Step 07 migration 0006 already enables and forces RLS on public.products;
-- this migration preserves that policy and adds no new product access path.

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.documents
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE public.chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chunks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.chunks
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

-- The application role exists from step 07. Keep it a non-owner without RLS
-- bypass and grant only the DML needed for semantic-search data and products.
ALTER ROLE stockroom_connector NOBYPASSRLS;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.documents, public.chunks
  TO stockroom_connector;
GRANT SELECT, UPDATE
  ON TABLE public.products
  TO stockroom_connector;

-- No HNSW or IVFFlat index is created here; index selection is evaluated later.
