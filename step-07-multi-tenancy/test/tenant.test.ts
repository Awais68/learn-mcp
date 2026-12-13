import { describe, expect, it } from "vitest";

import {
  tenantEnvelope,
  tenantKey,
  tenantObjectName,
  type TenantContext,
} from "../src/tenant.ts";
import {
  connectionStringForTenant,
  migrationTargets,
  resolveTenantRoute,
} from "../src/tenant-router.ts";

const context: TenantContext = {
  orgId: "company-a",
  userId: "user-1",
  role: "admin",
  tier: "shared",
  databaseBindingName: "HYPERDRIVE",
  requestId: "request-1",
};

describe("tenant-scoped helpers", () => {
  it("builds company-scoped KV keys", () => {
    expect(tenantKey(context, "settings")).toBe("org:company-a:settings");
    expect(tenantKey(context, "cache", "orders")).toBe(
      "org:company-a:cache:orders",
    );
    expect(() => tenantKey(context, "bad:part")).toThrow();
  });

  it("names a per-user object from verified identity", () => {
    expect(tenantObjectName(context)).toBe("org:company-a:user:user-1");
  });

  it("makes the tenant envelope for future background work", () => {
    expect(tenantEnvelope(context)).toEqual({
      orgId: "company-a",
      userId: "user-1",
      requestId: "request-1",
    });
  });
});

describe("tenant database routing", () => {
  it("uses the shared or enterprise Hyperdrive binding without tool tier checks", () => {
    const bindings = {
      HYPERDRIVE: { connectionString: "shared-test-binding" },
      ENTERPRISE_HYPERDRIVE: { connectionString: "enterprise-test-binding" },
    };
    expect(
      connectionStringForTenant(
        { tier: "shared", databaseBindingName: "HYPERDRIVE" },
        bindings,
      ),
    ).toBe("shared-test-binding");
    expect(
      connectionStringForTenant(
        { tier: "enterprise", databaseBindingName: "ENTERPRISE_HYPERDRIVE" },
        bindings,
      ),
    ).toBe("enterprise-test-binding");
  });

  it("plans migrations for each configured business database", () => {
    expect(
      migrationTargets({
        DATABASE_URL: "shared-placeholder",
        ENTERPRISE_DATABASE_URL: "enterprise-placeholder",
      }).map((target) => target.name),
    ).toEqual(["HYPERDRIVE", "ENTERPRISE_HYPERDRIVE"]);
    expect(migrationTargets({})).toEqual([]);
  });

  it("creates a shared route for a new company and honors an enterprise route", async () => {
    class FakeD1 {
      row: { tier: string; database_binding_name: string } | undefined;
      prepare(sql: string) {
        return {
          bind: (_orgId: string) => ({
            run: async () => {
              if (sql.includes("INSERT OR IGNORE") && this.row === undefined) {
                this.row = { tier: "shared", database_binding_name: "HYPERDRIVE" };
              }
            },
            first: async () => this.row,
          }),
        };
      }
    }
    const d1 = new FakeD1();
    const db = d1 as unknown as D1Database;
    await expect(resolveTenantRoute(db, "org-a")).resolves.toEqual({
      tier: "shared",
      databaseBindingName: "HYPERDRIVE",
    });
    d1.row = { tier: "enterprise", database_binding_name: "ENTERPRISE_HYPERDRIVE" };
    await expect(resolveTenantRoute(db, "org-enterprise")).resolves.toEqual({
      tier: "enterprise",
      databaseBindingName: "ENTERPRISE_HYPERDRIVE",
    });
  });
});
