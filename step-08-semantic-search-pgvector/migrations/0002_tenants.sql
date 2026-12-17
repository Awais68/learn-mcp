CREATE TABLE IF NOT EXISTS tenants (
  org_id TEXT PRIMARY KEY NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  tier TEXT NOT NULL CHECK (tier IN ('shared', 'enterprise')),
  database_binding_name TEXT NOT NULL CHECK (
    database_binding_name IN ('HYPERDRIVE', 'ENTERPRISE_HYPERDRIVE')
  ),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (
    (tier = 'shared' AND database_binding_name = 'HYPERDRIVE') OR
    (tier = 'enterprise' AND database_binding_name = 'ENTERPRISE_HYPERDRIVE')
  )
);
