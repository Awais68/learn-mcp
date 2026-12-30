import type { McpServer } from "@modelcontextprotocol/server";

import {
  inviteCompanyMember,
  listUserCompanies,
  removeCompanyMemberByEmail,
  type Auth,
} from "./auth.ts";
import {
  companySettingsOutput,
  emptyToolInput,
  inviteMemberInput,
  removeMemberInput,
  updateCompanySettingsInput,
} from "./db/company-tools.ts";
import { getCompanySettings, saveCompanySettings } from "./db/settings.ts";
import type { RequestDatabase } from "./db/client.ts";
import { adminOnlyMessage, isAdmin } from "./roles.ts";
import { readSettings, writeSettings, type SettingsCache } from "./settings-service.ts";
import type { Caller } from "./tenant.ts";

function failure(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

export function registerCompanyTools(
  server: McpServer,
  auth: Auth,
  caller: Caller,
  db: RequestDatabase,
  kv: SettingsCache,
  publicOrigin: string,
): void {
  server.registerTool(
    "list_my_companies",
    {
      title: "List your companies",
      description:
        "Lists the companies where you are a member. To work in a different company, " +
        "open the server's company picker, choose a company, then reconnect. " +
        "This tool cannot switch the company for the current token.",
      inputSchema: emptyToolInput,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      const context = await auth.$context;
      const companies = await listUserCompanies(context.adapter, caller.userId);
      return {
        content: [{ type: "text", text: `You belong to ${companies.length} compan${companies.length === 1 ? "y" : "ies"}. Open ${new URL("/companies", publicOrigin).toString()}, choose a company, and reconnect to switch.` }],
        structuredContent: { companies },
      };
    },
  );

  server.registerTool(
    "get_company_settings",
    {
      title: "Get your company settings",
      description: "Reads the settings for the company selected by your verified connection.",
      inputSchema: emptyToolInput,
      outputSchema: companySettingsOutput,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const settings = await readSettings(caller, kv, (orgId) => getCompanySettings(db, orgId));
        return { content: [{ type: "text", text: "Company settings loaded." }], structuredContent: settings };
      } catch {
        return failure("Company settings could not be loaded. Try again shortly.");
      }
    },
  );

  server.registerTool(
    "update_company_settings",
    {
      title: "Update company settings",
      description: "Updates currency, fiscal-year start month, or sales threshold. Owners and admins only.",
      inputSchema: updateCompanySettingsInput,
      outputSchema: companySettingsOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (patch) => {
      if (!isAdmin(caller)) return failure(adminOnlyMessage(caller, "updating company settings"));
      try {
        await writeSettings(caller, kv, patch, (orgId, value) => saveCompanySettings(db, orgId, value));
        const settings = await readSettings(caller, kv, (orgId) => getCompanySettings(db, orgId));
        return { content: [{ type: "text", text: "Company settings updated." }], structuredContent: settings };
      } catch {
        return failure("Company settings could not be updated. No cache was retained; try again shortly.");
      }
    },
  );

  server.registerTool(
    "invite_member",
    {
      title: "Invite a member",
      description: "Creates a seven-day invitation for a member or admin. Owners/admins only. The server sends no email; share the returned acceptance link out of band.",
      inputSchema: inviteMemberInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ email, role }) => {
      if (!isAdmin(caller)) return failure(adminOnlyMessage(caller, "inviting a member"));
      try {
        const context = await auth.$context;
        const invitationId = await inviteCompanyMember(context.adapter, {
          orgId: caller.orgId,
          inviterId: caller.userId,
          email,
          role,
        });
        const acceptUrl = new URL("/invitation/accept", publicOrigin);
        acceptUrl.searchParams.set("invitationId", invitationId);
        return {
          content: [{ type: "text", text: `Invitation created for ${email}. No email was sent; share this link with the invitee: ${acceptUrl.toString()}` }],
          structuredContent: { invitationId, acceptUrl: acceptUrl.toString(), expiresInDays: 7 },
        };
      } catch (error) {
        return failure(error instanceof Error ? error.message : "The invitation could not be created.");
      }
    },
  );

  server.registerTool(
    "remove_member",
    {
      title: "Remove a company member",
      description: "Removes a member by their email address from your company. Owners/admins only. Their existing token is refused on its next request.",
      inputSchema: removeMemberInput,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ email }) => {
      if (!isAdmin(caller)) return failure(adminOnlyMessage(caller, "removing a member"));
      try {
        const context = await auth.$context;
        const result = await removeCompanyMemberByEmail(context.adapter, caller.orgId, email);
        if (result === "not-found") return failure("That email is not a member of this company.");
        if (result === "owner") return failure("A company owner cannot be removed with this tool.");
        return { content: [{ type: "text", text: "Member removed. Their next request will be refused." }], structuredContent: { removed: true } };
      } catch {
        return failure("The member could not be removed. Try again shortly.");
      }
    },
  );
}
