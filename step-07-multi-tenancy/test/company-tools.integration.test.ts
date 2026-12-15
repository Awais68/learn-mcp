import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { as, call, PROTOCOL_VERSION, rpc, readResult } from "./mcp.ts";
import { connect } from "./oauth.ts";
import { ORIGIN } from "./oauth.ts";

async function addMember(ownerOrgId: string, email: string, name: string) {
  await connect({ email, password: "correct-horse-battery", name });
  await env.AUTH_DB.prepare(
    "UPDATE member SET organizationId = ?, role = 'member' WHERE userId = (SELECT id FROM \"user\" WHERE email = ?)",
  ).bind(ownerOrgId, email).run();
  return connect({ email, password: "correct-horse-battery", name });
}

describe("company tools", () => {
  it("refuses member settings and membership changes while an admin succeeds", async () => {
    const admin = await connect({
      email: "phase4-admin@company.example",
      password: "correct-horse-battery",
      name: "Phase 4 Admin",
    });
    const member = await addMember(admin.orgId, "phase4-member@company.example", "Phase 4 Member");

    const denied = await Promise.all([
      as(member).callTool("update_company_settings", { currency: "CAD" }),
      as(member).callTool("invite_member", { email: "new@company.example" }),
      as(member).callTool("remove_member", { email: "other@company.example" }),
    ]);
    expect(denied.every((result) => result.isError)).toBe(true);
    expect(denied.map((result) => result.content[0].text)).toEqual(
      expect.arrayContaining([expect.stringContaining("owner or admin")]),
    );

    const updated = await as(admin).callTool("update_company_settings", {
      currency: "CAD",
      fiscalYearStart: 4,
      salesThreshold: 1250,
    });
    expect(updated.isError).toBeFalsy();
    expect(updated.structuredContent).toEqual({
      currency: "CAD",
      fiscalYearStart: 4,
      salesThreshold: "1250.00",
    });

    const key = `org:${admin.orgId}:settings`;
    expect(await env.SETTINGS_KV.get(key, "json")).toEqual(updated.structuredContent);

    const removed = await as(admin).callTool("remove_member", { email: "PHASE4-MEMBER@company.example" });
    expect(removed.structuredContent).toEqual({ removed: true });
    const nextRequest = await as(member).send("tools/list");
    expect(nextRequest.error?.message).toContain("no longer a member");
  });

  it("keeps company settings and cache values isolated", async () => {
    const a = await connect({ email: "settings-a@example.com", password: "correct-horse-battery", name: "A" });
    const b = await connect({ email: "settings-b@example.com", password: "correct-horse-battery", name: "B" });
    await as(a).callTool("update_company_settings", { currency: "CAD" });
    const bSettings = await as(b).callTool("get_company_settings", {});
    expect(bSettings.structuredContent.currency).toBe("USD");
    expect(await env.SETTINGS_KV.get(`org:${b.orgId}:settings`, "json")).toEqual(bSettings.structuredContent);
  });

  it("rejects invitation acceptance when the signed-in verified email differs", async () => {
    const owner = await connect({ email: "invite-owner@example.com", password: "correct-horse-battery", name: "Owner" });
    const invite = await as(owner).callTool("invite_member", { email: "invited@example.com", role: "member" });
    expect(invite.isError).toBeFalsy();

    const other = await connect({ email: "wrong-invitee@example.com", password: "correct-horse-battery", name: "Wrong Invitee" });
    await env.AUTH_DB.prepare('UPDATE "user" SET emailVerified = 1 WHERE id = ?').bind(other.userId).run();
    const response = await SELF.fetch(
      new Request(`${ORIGIN}/api/auth/organization/accept-invitation`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: other.cookie,
        },
        body: JSON.stringify({ invitationId: invite.structuredContent.invitationId }),
      }),
    );
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("verified email address named on this invitation");
  });

  it("publishes safe tool annotations and no company/user ids in input schemas", async () => {
    const response = await SELF.fetch(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${(await connect({ email: "annotation@example.com", password: "correct-horse-battery", name: "Annotations" })).accessToken}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {
            _meta: {
              "io.modelcontextprotocol/protocol-version": PROTOCOL_VERSION,
              "io.modelcontextprotocol/client-info": { name: "test", version: "1" },
            },
          },
        }),
      }),
    );
    const result = await readResult(response);
    const tools = result.result.tools as Array<{ name: string; inputSchema: { properties?: Record<string, unknown> }; annotations?: Record<string, unknown> }>;
    const settings = tools.find((tool) => tool.name === "update_company_settings");
    const remove = tools.find((tool) => tool.name === "remove_member");
    expect(settings?.annotations?.readOnlyHint).toBe(false);
    expect(remove?.annotations?.destructiveHint).toBe(true);
    expect(Object.keys(remove?.inputSchema.properties ?? {})).toEqual(["email"]);
    for (const tool of tools) {
      const keys = Object.keys(tool.inputSchema.properties ?? {});
      expect(keys.filter((key) => ["org_id", "orgId", "user_id", "userId"].includes(key))).toEqual([]);
    }
  });
});
