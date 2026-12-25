-- Run on the step's Neon branch after product embeddings have been populated.
-- Run as the database owner: this adds the product HNSW index to the branch.
RESET ROLE;
CREATE INDEX IF NOT EXISTS products_description_embedding_hnsw_idx
  ON public.products USING hnsw (description_embedding vector_cosine_ops)
  WHERE description_embedding IS NOT NULL;
BEGIN;
SET LOCAL ROLE stockroom_connector;
SELECT set_config('app.tenant_id', :'org_id', true);

-- Exact top three (planner cannot use the HNSW index while enable_indexscan is off).
SET LOCAL enable_indexscan = off;
SET LOCAL enable_bitmapscan = off;
CREATE TEMP TABLE exact_top3 ON COMMIT DROP AS
SELECT product_id FROM public.products
 WHERE org_id = :'org_id' AND description_embedding IS NOT NULL
   AND description_embedding_model_id = '@cf/baai/bge-m3'
 ORDER BY description_embedding <=> :'query_vector'::vector
 LIMIT 3;
EXPLAIN (ANALYZE, BUFFERS)
SELECT product_id, 1 - (description_embedding <=> :'query_vector'::vector) AS score
  FROM public.products
 WHERE org_id = :'org_id' AND description_embedding IS NOT NULL
   AND description_embedding_model_id = '@cf/baai/bge-m3'
 ORDER BY description_embedding <=> :'query_vector'::vector
 LIMIT 3;

SET LOCAL enable_indexscan = on;
SET LOCAL enable_bitmapscan = on;
SET LOCAL enable_seqscan = off;
EXPLAIN (ANALYZE, BUFFERS)
SELECT product_id, 1 - (description_embedding <=> :'query_vector'::vector) AS score
  FROM public.products
 WHERE org_id = :'org_id' AND description_embedding IS NOT NULL
   AND description_embedding_model_id = '@cf/baai/bge-m3'
 ORDER BY description_embedding <=> :'query_vector'::vector
 LIMIT 3;

CREATE TEMP TABLE approximate_top3 ON COMMIT DROP AS
SELECT product_id FROM public.products
 WHERE org_id = :'org_id' AND description_embedding IS NOT NULL
   AND description_embedding_model_id = '@cf/baai/bge-m3'
 ORDER BY description_embedding <=> :'query_vector'::vector
 LIMIT 3;
SELECT count(*) AS top3_overlap, 3 AS expected_max
  FROM exact_top3 JOIN approximate_top3 USING (product_id);
ROLLBACK;
