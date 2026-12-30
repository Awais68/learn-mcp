-- Local source only: apply only in a separately approved Step 09 environment.
CREATE TABLE order_submissions (
  org_id text NOT NULL REFERENCES companies(org_id),
  user_id text NOT NULL,
  idempotency_key uuid NOT NULL,
  request jsonb NOT NULL,
  response jsonb,
  PRIMARY KEY (org_id, user_id, idempotency_key)
);
ALTER TABLE order_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_submissions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON order_submissions
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE ON order_submissions TO stockroom_connector;
