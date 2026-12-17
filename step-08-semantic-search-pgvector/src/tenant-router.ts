export type TenantTier = "shared" | "enterprise";
export type TenantBindingName = "HYPERDRIVE" | "ENTERPRISE_HYPERDRIVE";

export type TenantRoute = {
  tier: TenantTier;
  databaseBindingName: TenantBindingName;
};

export type HyperdriveBinding = { connectionString: string };

export type DatabaseBindings = {
  HYPERDRIVE?: HyperdriveBinding;
  ENTERPRISE_HYPERDRIVE?: HyperdriveBinding;
  DATABASE_URL?: string;
  ENTERPRISE_DATABASE_URL?: string;
};

/** Resolve tenant metadata once; new companies begin on the shared tier. */
export async function resolveTenantRoute(
  authDb: D1Database,
  orgId: string,
): Promise<TenantRoute> {
  await authDb
    .prepare(
      `INSERT OR IGNORE INTO tenants (org_id, tier, database_binding_name)
       VALUES (?, 'shared', 'HYPERDRIVE')`,
    )
    .bind(orgId)
    .run();

  const row = await authDb
    .prepare(
      `SELECT tier, database_binding_name
         FROM tenants
        WHERE org_id = ?`,
    )
    .bind(orgId)
    .first<{ tier: string; database_binding_name: string }>();

  if (row?.tier === "shared" && row.database_binding_name === "HYPERDRIVE") {
    return { tier: "shared", databaseBindingName: "HYPERDRIVE" };
  }
  if (
    row?.tier === "enterprise" &&
    row.database_binding_name === "ENTERPRISE_HYPERDRIVE"
  ) {
    return { tier: "enterprise", databaseBindingName: "ENTERPRISE_HYPERDRIVE" };
  }
  throw new Error("The tenant database route is missing or invalid.");
}

/** The only tier-aware selection point; tools receive only RequestDatabase. */
export function connectionStringForTenant(
  route: TenantRoute,
  bindings: DatabaseBindings,
): string {
  const name = route.databaseBindingName;
  const binding = bindings[name];
  if (binding?.connectionString) return binding.connectionString;

  const local =
    route.tier === "shared"
      ? bindings.DATABASE_URL
      : bindings.ENTERPRISE_DATABASE_URL;
  return local?.trim() ?? "";
}

export function migrationTargets(
  values: Pick<DatabaseBindings, "DATABASE_URL" | "ENTERPRISE_DATABASE_URL">,
): Array<{ name: TenantBindingName; connectionString: string }> {
  const targets: Array<{ name: TenantBindingName; connectionString: string }> = [];
  if (values.DATABASE_URL?.trim()) {
    targets.push({ name: "HYPERDRIVE", connectionString: values.DATABASE_URL });
  }
  if (values.ENTERPRISE_DATABASE_URL?.trim()) {
    targets.push({
      name: "ENTERPRISE_HYPERDRIVE",
      connectionString: values.ENTERPRISE_DATABASE_URL,
    });
  }
  return targets;
}
