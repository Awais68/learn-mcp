-- Step 08: rename semantic search tables for clarity.
-- Renames the generic 'documents' and 'chunks' to 'policy_documents' and 'policy_passages'.
-- No new columns or tables are created here.

-- 1. Rename the tables
ALTER TABLE public.documents RENAME TO policy_documents;
ALTER TABLE public.chunks RENAME TO policy_passages;

-- 2. Rename the primary key indexes
ALTER INDEX public.documents_pkey RENAME TO policy_documents_pkey;
ALTER INDEX public.chunks_pkey RENAME TO policy_passages_pkey;

-- 3. Rename constraints on the passages table
ALTER TABLE public.policy_passages RENAME CONSTRAINT chunks_org_id_document_id_fkey TO policy_passages_org_id_document_id_fkey;
ALTER TABLE public.policy_passages RENAME CONSTRAINT chunks_org_id_document_id_ordinal_key TO policy_passages_org_id_document_id_ordinal_key;

-- The policies named 'tenant_isolation' remain on the renamed tables, and
-- the grants to 'stockroom_connector' follow the rename.
