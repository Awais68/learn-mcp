/**
 * Phase 2: every surface is scoped to the verified caller.
 *
 * The point is not that the note tools work (notes.test.ts covers that). The
 * point is that a different person, in a different company, gets their own
 * empty view and cannot touch another person's note through any surface —
 * tools, resources/list, resources/read, completion, prompts, or a guessed
 * note:// URI. The boundary is not only the company: a colleague inside the
 * same company cannot reach another member's note either. The same rule
 * applies to the admin-only tool: same company, different role.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { as, callTool, clearNotes } from "./mcp.ts";
import { connect, removeFromCompany, setRole } from "./oauth.ts";

beforeEach(clearNotes);

describe("cross-company isolation", () => {
  it("user B cannot list, read, delete, or discover user A's note", async () => {
    const a = await connect({
      email: "a@company-a.example",
      password: "correct-horse-battery",
      name: "A",
    });
    const b = await connect({
      email: "b@company-b.example",
      password: "correct-horse-battery",
      name: "B",
    });

    const created = await as(a).callTool("create_note", {
      account: "Karachi Foods",
      kind: "call",
      body: "A's private note.",
    });
    const noteId = created.structuredContent.note.id as string;

    const bList = await as(b).callTool("list_notes", {});
    expect(bList.structuredContent.notes).toEqual([]);
    expect(bList.content[0].text).toContain("have not recorded any notes");

    const bGet = await as(b).callTool("get_note", { id: noteId });
    expect(bGet.isError).toBe(true);
    expect(bGet.content[0].text).toContain("You have no note with id");

    const bDelete = await as(b).callTool("delete_note", { id: noteId, confirm: true });
    expect(bDelete.isError).toBe(true);
    expect(bDelete.content[0].text).toContain("nothing was deleted");

    // A's note still exists.
    const aGet = await as(a).callTool("get_note", { id: noteId });
    expect(aGet.isError).toBeFalsy();
    expect(aGet.structuredContent.note.body).toBe("A's private note.");
  });

  it("user B cannot read or complete a guessed note:// URI from user A", async () => {
    const a = await connect({
      email: "uri-a@company-a.example",
      password: "correct-horse-battery",
      name: "URI A",
    });
    const b = await connect({
      email: "uri-b@company-b.example",
      password: "correct-horse-battery",
      name: "URI B",
    });

    const created = await as(a).callTool("create_note", {
      account: "Lahore Mart",
      kind: "meeting",
      body: "A's meeting note.",
    });
    const noteId = created.structuredContent.note.id as string;
    const uri = `note://${encodeURIComponent(noteId)}`;

    const bResources = await as(b).call("resources/list");
    expect(bResources.resources).toEqual([]);

    const bRead = await as(b).send("resources/read", { uri });
    expect(bRead.result).toBeUndefined();
    expect(bRead.error.code).toBe(-32602);
    expect(bRead.error.data).toEqual({ uri });

    const bComplete = await as(b).call("completion/complete", {
      ref: { type: "ref/resource", uri: "note://{id}" },
      argument: { name: "id", value: noteId.slice(0, 8) },
    });
    expect(bComplete.completion.values).toEqual([]);
  });

  it("prompts and account completion are scoped to the caller's own notes", async () => {
    const a = await connect({
      email: "prompt-a@company-a.example",
      password: "correct-horse-battery",
      name: "Prompt A",
    });
    const b = await connect({
      email: "prompt-b@company-b.example",
      password: "correct-horse-battery",
      name: "Prompt B",
    });

    await as(a).callTool("create_note", {
      account: "Karachi Foods",
      kind: "call",
      body: "A only.",
    });

    const bPrompt = await as(b).call("prompts/get", {
      name: "summarize_notes",
      arguments: { account: "Karachi Foods" },
    });
    const text = bPrompt.messages[0].content.text as string;
    expect(text).toContain('account: "Karachi Foods"'); // prompt echoes requested arg
    // But B's own note listing/completion must not reveal A's account.
    const bAccounts = await as(b).call("completion/complete", {
      ref: { type: "ref/prompt", name: "summarize_notes" },
      argument: { name: "account", value: "" },
    });
    expect(bAccounts.completion.values).toEqual([]);

    const bList = await as(b).callTool("list_notes", { account: "Karachi Foods" });
    expect(bList.structuredContent.notes).toEqual([]);
  });

  it("a user removed mid-session cannot read their own notes anymore", async () => {
    const a = await connect({
      email: "removed-mid@company-a.example",
      password: "correct-horse-battery",
      name: "Removed",
    });
    await as(a).callTool("create_note", {
      account: "Karachi Foods",
      kind: "call",
      body: "Will become inaccessible.",
    });

    await removeFromCompany(a.userId);

    const result = await as(a).send("tools/call", {
      name: "list_notes",
      arguments: {},
    });
    // The gate returns 403 JSON-RPC-shaped error.
    expect(result.error.message).toContain("no longer a member");
  });
});

describe("same-company users", () => {
  it("a colleague in the same company cannot read another member's note", async () => {
    const owner = await connect({
      email: "shared-owner@shared-company.example",
      password: "correct-horse-battery",
      name: "Shared Owner",
    });

    // The colleague signs up with their own personal company, is moved into
    // the owner's company as an ordinary member, then reconnects so the new
    // token carries the owner's org_id.
    const first = await connect({
      email: "colleague@elsewhere.example",
      password: "correct-horse-battery",
      name: "Colleague",
    });
    await moveMemberToCompany(first.userId, owner.orgId, "member");
    const colleague = await connect({
      email: "colleague@elsewhere.example",
      password: "correct-horse-battery",
      name: "Colleague",
    });

    // Same company, different person: that is the whole point of this test.
    expect(colleague.orgId).toBe(owner.orgId);
    expect(colleague.userId).not.toBe(owner.userId);

    const created = await as(owner).callTool("create_note", {
      account: "Hyderabad Traders",
      kind: "visit",
      body: "The owner's own note.",
    });
    const noteId = created.structuredContent.note.id as string;
    const uri = `note://${encodeURIComponent(noteId)}`;

    // The `user:` segment of the KV key is a boundary too, not only `org:`.
    const list = await as(colleague).callTool("list_notes", {});
    expect(list.structuredContent.notes).toEqual([]);

    const get = await as(colleague).callTool("get_note", { id: noteId });
    expect(get.isError).toBe(true);
    expect(get.content[0].text).toContain("You have no note with id");

    const deleted = await as(colleague).callTool("delete_note", {
      id: noteId,
      confirm: true,
    });
    expect(deleted.isError).toBe(true);
    expect(deleted.content[0].text).toContain("nothing was deleted");

    const resources = await as(colleague).call("resources/list");
    expect(resources.resources).toEqual([]);

    const read = await as(colleague).send("resources/read", { uri });
    expect(read.result).toBeUndefined();
    expect(read.error.code).toBe(-32602);

    const completion = await as(colleague).call("completion/complete", {
      ref: { type: "ref/resource", uri: "note://{id}" },
      argument: { name: "id", value: noteId.slice(0, 8) },
    });
    expect(completion.completion.values).toEqual([]);

    // Nothing the colleague did reached the owner's note.
    const ownerGet = await as(owner).callTool("get_note", { id: noteId });
    expect(ownerGet.isError).toBeFalsy();
    expect(ownerGet.structuredContent.note.body).toBe("The owner's own note.");
  });
});

describe("same-company roles", () => {
  it("owner/admin can list company members; member gets a clear error", async () => {
    const owner = await connect({
      email: "owner-role@same-company.example",
      password: "correct-horse-battery",
      name: "Owner",
    });

    // Create a second user (gets their own personal company), then move their
    // membership into the owner's company as a member and reconnect so the new
    // token carries the owner's org_id.
    const memberFirst = await connect({
      email: "member-role@other-company.example",
      password: "correct-horse-battery",
      name: "Member",
    });
    await moveMemberToCompany(memberFirst.userId, owner.orgId, "member");
    const member = await connect({
      email: "member-role@other-company.example",
      password: "correct-horse-battery",
      name: "Member",
    });
    expect(member.orgId).toBe(owner.orgId);

    const ownerResult = await as(owner).callTool("list_company_members", {});
    expect(ownerResult.isError).toBeFalsy();
    const names = ownerResult.structuredContent.members.map((m: { name: string }) => m.name);
    expect(names).toContain("Owner");
    expect(names).toContain("Member");

    const memberResult = await as(member).callTool("list_company_members", {});
    expect(memberResult.isError).toBe(true);
    expect(memberResult.content[0].text).toContain('You are a "member"');
    expect(memberResult.content[0].text).toContain("owner or admin");
    expect(memberResult.content[0].text).toContain("do not retry");

    // Promote to admin and confirm access. Role is re-read from DB per request,
    // so the existing token is enough.
    await setRole(member.userId, "admin");
    const adminResult = await as(member).callTool("list_company_members", {});
    expect(adminResult.isError).toBeFalsy();
  });
});

// Helper uses D1 directly through the test env binding.
import { env } from "cloudflare:test";

async function moveMemberToCompany(userId: string, organizationId: string, role: string) {
  await env.AUTH_DB.prepare("UPDATE member SET organizationId = ?, role = ? WHERE userId = ?")
    .bind(organizationId, role, userId)
    .run();
}
