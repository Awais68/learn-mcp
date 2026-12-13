import { describe, expect, it } from "vitest";

import { membershipForActiveCompany } from "../../src/auth.ts";
import { connectionStringForTenant, migrationTargets } from "../../src/tenant-router.ts";
import { tenantKey } from "../../src/tenant.ts";

describe("tenant isolation unit checks", () => {
  it("keeps browser-selected company and token membership aligned", () => {
    const memberships = [
      { organizationId: "shared-org", role: "admin" },
      { organizationId: "enterprise-org", role: "member" },
    ];
    expect(membershipForActiveCompany(memberships, "enterprise-org")).toBe(memberships[1]);
    expect(membershipForActiveCompany(memberships, undefined)).toBeNull();
  });

  it("routes shared and enterprise contexts only to their allow-listed bindings", () => {
    const bindings = {
      HYPERDRIVE: { connectionString: "test-shared" },
      ENTERPRISE_HYPERDRIVE: { connectionString: "test-enterprise" },
    };
    expect(connectionStringForTenant({ tier: "shared", databaseBindingName: "HYPERDRIVE" }, bindings)).toBe("test-shared");
    expect(connectionStringForTenant({ tier: "enterprise", databaseBindingName: "ENTERPRISE_HYPERDRIVE" }, bindings)).toBe("test-enterprise");
    expect(migrationTargets({ DATABASE_URL: "s", ENTERPRISE_DATABASE_URL: "e" }).length).toBe(2);
  });

  it("builds keys that cannot collide between companies", () => {
    const context = { orgId: "company-a", userId: "u", role: "member", tier: "shared" as const, databaseBindingName: "HYPERDRIVE" as const, requestId: "r" };
    expect(tenantKey(context, "settings")).toBe("org:company-a:settings");
    expect(tenantKey({ ...context, orgId: "company-b" }, "settings")).toBe("org:company-b:settings");
  });
});
