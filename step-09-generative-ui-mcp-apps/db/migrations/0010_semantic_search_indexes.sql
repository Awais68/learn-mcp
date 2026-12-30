CREATE INDEX IF NOT EXISTS chunks_org_id_idx
  ON public.chunks (org_id);

CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw_idx
  ON public.chunks USING hnsw (embedding vector_cosine_ops);
