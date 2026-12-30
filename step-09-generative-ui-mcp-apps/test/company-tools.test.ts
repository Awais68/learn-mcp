import { describe, expect, it } from "vitest";

import { isAdmin } from "../src/roles.ts";
import { membershipForActiveCompany } from "../src/auth.ts";
import { readSettings, writeSettings, type SettingsCache } from "../src/settings-service.ts";
import { verifiedInvitationEmailMatches } from "../src/invitations.ts";
import type { TenantContext } from "../src/tenant.ts";

const base = {
  userId: "user-1",
  requestId: "request-1",
  databaseBindingName: "HYPERDRIVE" as const,
};

class MemoryKv implements SettingsCache {
  readonly values = new Map<string, string>();
  async get<T>(key: string, _type: "json"): Promise<T | null> {
    const value = this.values.get(key);
    return value === undefined ? null : (JSON.parse(value) as T);
  }
  async put(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.values.delete(key);
  }
}

describe("company tools without external databases", () => {
  it("issues a token for the selected company when a user has several memberships", () => {
    const memberships = [
      { organizationId: "org-a", role: "admin" },
      { organizationId: "org-b", role: "member" },
    ];
    expect(membershipForActiveCompany(memberships, "org-b")).toEqual(memberships[1]);
    expect(membershipForActiveCompany(memberships, undefined)).toBeNull();
    expect(membershipForActiveCompany([memberships[0]!], undefined)).toEqual(memberships[0]);
  });

  it("allows only owner/admin roles for administrative operations", () => {
    expect(isAdmin({ ...base, orgId: "a", tier: "shared", role: "admin" })).toBe(true);
    expect(isAdmin({ ...base, orgId: "a", tier: "shared", role: "owner" })).toBe(true);
    expect(isAdmin({ ...base, orgId: "a", tier: "shared", role: "member" })).toBe(false);
  });

  it("uses separate org-scoped settings cache entries and clears the updated one", async () => {
    const kv = new MemoryKv();
    const a: TenantContext = { ...base, orgId: "org-a", tier: "shared", role: "admin" };
    const b: TenantContext = { ...base, orgId: "org-b", tier: "shared", role: "admin" };
    let aSettings = { currency: "USD", fiscalYearStart: 1, salesThreshold: "0.00" };
    const bSettings = { currency: "EUR", fiscalYearStart: 4, salesThreshold: "50.00" };
    const load = async (orgId: string) => orgId === "org-a" ? aSettings : bSettings;

    await readSettings(a, kv, load);
    await readSettings(b, kv, load);
    expect([...kv.values.keys()]).toEqual(["org:org-a:settings", "org:org-b:settings"]);

    await writeSettings(a, kv, { currency: "CAD" }, async (_orgId, patch) => {
      aSettings = { ...aSettings, currency: patch.currency ?? aSettings.currency };
    });
    expect(kv.values.has("org:org-a:settings")).toBe(false);
    expect(await readSettings(a, kv, load)).toEqual({
      currency: "CAD",
      fiscalYearStart: 1,
      salesThreshold: "0.00",
    });
    expect(await readSettings(b, kv, load)).toEqual(bSettings);
  });

  it("requires a verified email matching the invitation", () => {
    expect(verifiedInvitationEmailMatches(true, "Rep@Example.com", "rep@example.com")).toBe(true);
    expect(verifiedInvitationEmailMatches(false, "rep@example.com", "rep@example.com")).toBe(false);
    expect(verifiedInvitationEmailMatches(true, "other@example.com", "rep@example.com")).toBe(false);
  });
});
