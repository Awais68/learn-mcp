/**
 * Tests for the notes toolset, run inside workerd against a real KV binding
 * (the preview namespace from wrangler.jsonc).
 *
 * These go through `/mcp` as JSON-RPC rather than calling `src/notes.ts`
 * directly, because the thing worth testing is the contract a model sees:
 * the tool list, the schemas, the structured content and the error results.
 */

import { SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

const MCP_URL = "https://example.com/mcp";
const PROTOCOL_VERSION = "2026-07-28";

let nextId = 1;

function rpc(method: string, params: Record<string, unknown> = {}) {
  return new Request(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextId++,
      method,
      params: {
        ...params,
        // Since 2026-07-28 there is no handshake: every request carries the
        // protocol version and the client's info in `_meta`.
        _meta: {
          "io.modelcontextprotocol/protocol-version": PROTOCOL_VERSION,
          "io.modelcontextprotocol/client-info": { name: "notes-test", version: "1.0.0" },
        },
      },
    }),
  });
}

/** Reads a JSON-RPC result from either a JSON body or an SSE stream. */
async function readResult(response: Response): Promise<any> {
  const text = await response.text();
  if ((response.headers.get("content-type") ?? "").includes("text/event-stream")) {
    const last = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice("data:".length).trim())
      .at(-1);
    if (last === undefined) throw new Error(`No SSE data frame: ${text}`);
    return JSON.parse(last);
  }
  return JSON.parse(text);
}

async function callTool(name: string, args: Record<string, unknown> = {}) {
  const response = await SELF.fetch(rpc("tools/call", { name, arguments: args }));
  const message = await readResult(response);
  if (message.error !== undefined) {
    throw new Error(`JSON-RPC error from ${name}: ${JSON.stringify(message.error)}`);
  }
  return message.result;
}

/** Deletes every note, so each test starts from a known store. */
async function clearNotes() {
  for (;;) {
    const result = await callTool("list_notes", { limit: 50 });
    const notes: Array<{ id: string }> = result.structuredContent.notes;
    if (notes.length === 0 && result.structuredContent.nextCursor === null) return;
    for (const note of notes) {
      await callTool("delete_note", { id: note.id, confirm: true });
    }
    if (result.structuredContent.nextCursor === null) return;
  }
}

beforeEach(clearNotes);

describe("tools/list", () => {
  it("advertises the four notes tools, and not the bad one", async () => {
    const message = await readResult(await SELF.fetch(rpc("tools/list")));
    const names = message.result.tools.map((t: { name: string }) => t.name);

    expect(names.sort()).toEqual(["create_note", "delete_note", "get_note", "list_notes"]);
    // ENABLE_BAD_TOOL is "false" in wrangler.jsonc.
    expect(names).not.toContain("do_note_stuff");
  });

  it("gives every tool a description, and the model-facing annotations", async () => {
    const message = await readResult(await SELF.fetch(rpc("tools/list")));
    const tools: Array<{ name: string; description?: string; annotations?: Record<string, unknown> }> =
      message.result.tools;

    for (const tool of tools) {
      expect(tool.description, `${tool.name} has no description`).toBeTruthy();
      expect((tool.description ?? "").length, `${tool.name}'s description is too terse`)
        .toBeGreaterThan(80);
    }

    const byName = new Map(tools.map((t) => [t.name, t]));
    expect(byName.get("list_notes")?.annotations?.readOnlyHint).toBe(true);
    expect(byName.get("get_note")?.annotations?.readOnlyHint).toBe(true);
    expect(byName.get("create_note")?.annotations?.readOnlyHint).toBe(false);
    expect(byName.get("create_note")?.annotations?.destructiveHint).toBe(false);
    // The one that makes a host ask the user first.
    expect(byName.get("delete_note")?.annotations?.destructiveHint).toBe(true);
  });
});

describe("create_note", () => {
  it("stores a note and returns both a summary and structured content", async () => {
    const result = await callTool("create_note", {
      account: "Karachi Foods",
      kind: "call",
      body: "Called Ali — wants a price list by Friday.",
      followUpOn: "2026-12-11",
    });

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toContain("Karachi Foods");
    expect(result.content[0].text).toContain("2026-12-11");

    const note = result.structuredContent.note;
    expect(note.account).toBe("Karachi Foods");
    expect(note.kind).toBe("call");
    expect(note.followUpOn).toBe("2026-12-11");
    // The id is issued by the server and carries the account slug.
    expect(note.id).toMatch(/^karachi-foods:[0-9a-f-]{36}$/);
    expect(note.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("rejects an unknown kind at the schema, before the handler runs", async () => {
    const result = await callTool("create_note", {
      account: "Karachi Foods",
      kind: "pigeon",
      body: "Sent a bird.",
    });

    expect(result.isError).toBe(true);
    // The enum's allowed values reach the model, so it can retry correctly.
    expect(JSON.stringify(result.content)).toMatch(/call|meeting|email|visit|other/);
  });

  it("rejects a missing body", async () => {
    const result = await callTool("create_note", { account: "Karachi Foods", kind: "call" });
    expect(result.isError).toBe(true);
  });

  it("rejects a body over the 2000-character limit", async () => {
    const result = await callTool("create_note", {
      account: "Karachi Foods",
      kind: "call",
      body: "x".repeat(2001),
    });
    expect(result.isError).toBe(true);
  });

  it("returns a recoverable error for a date that is not a real day", async () => {
    const result = await callTool("create_note", {
      account: "Karachi Foods",
      kind: "call",
      body: "Follow up after stocktake.",
      followUpOn: "2026-02-31",
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("2026-02-31");
    // It says what a good value looks like, not just that this one is bad.
    expect(result.content[0].text).toContain("YYYY-MM-DD");
  });
});

describe("get_note", () => {
  it("reads back the full body", async () => {
    const created = await callTool("create_note", {
      account: "Lahore Mart",
      kind: "meeting",
      body: "Met the buying team. They want 30-day terms before they commit.",
    });

    const result = await callTool("get_note", { id: created.structuredContent.note.id });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.note.body).toContain("30-day terms");
    expect(result.content[0].text).toContain("Lahore Mart");
  });

  it("tells the model its id was never issued by this server", async () => {
    const result = await callTool("get_note", { id: "note-7" });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("list_notes");
  });

  it("tells the model a well-formed id does not exist", async () => {
    const result = await callTool("get_note", {
      id: "karachi-foods:00000000-0000-0000-0000-000000000000",
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("No note with id");
  });
});

describe("list_notes", () => {
  it("says so plainly when there is nothing to list", async () => {
    const result = await callTool("list_notes", {});

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent.notes).toEqual([]);
    expect(result.content[0].text).toContain("create_note");
  });

  it("filters by account, ignoring case and punctuation", async () => {
    await callTool("create_note", { account: "Karachi Foods", kind: "call", body: "One." });
    await callTool("create_note", { account: "Karachi Foods", kind: "email", body: "Two." });
    await callTool("create_note", { account: "Lahore Mart", kind: "call", body: "Three." });

    const result = await callTool("list_notes", { account: "karachi foods." });

    expect(result.structuredContent.notes).toHaveLength(2);
    for (const note of result.structuredContent.notes) {
      expect(note.account).toBe("Karachi Foods");
    }
  });

  it("filters by kind", async () => {
    await callTool("create_note", { account: "Karachi Foods", kind: "call", body: "A call." });
    await callTool("create_note", { account: "Karachi Foods", kind: "visit", body: "A visit." });

    const result = await callTool("list_notes", { kind: "visit" });

    expect(result.structuredContent.notes).toHaveLength(1);
    expect(result.structuredContent.notes[0].kind).toBe("visit");
  });

  it("returns previews, not whole bodies", async () => {
    const body = `Opening line. ${"detail ".repeat(60)}`;
    await callTool("create_note", { account: "Karachi Foods", kind: "call", body });

    const result = await callTool("list_notes", {});
    const preview: string = result.structuredContent.notes[0].preview;

    expect(preview.length).toBeLessThanOrEqual(120);
    expect(preview).toContain("Opening line.");
    expect(preview.endsWith("...")).toBe(true);
  });

  it("pages with a cursor and reports that more remain", async () => {
    for (let i = 0; i < 5; i++) {
      await callTool("create_note", {
        account: "Karachi Foods",
        kind: "call",
        body: `Call number ${i}.`,
      });
    }

    const first = await callTool("list_notes", { limit: 2 });
    expect(first.structuredContent.notes).toHaveLength(2);
    expect(first.structuredContent.truncated).toBe(true);
    expect(first.structuredContent.nextCursor).toBeTruthy();

    const second = await callTool("list_notes", {
      limit: 2,
      cursor: first.structuredContent.nextCursor,
    });
    expect(second.structuredContent.notes).toHaveLength(2);

    const firstIds = first.structuredContent.notes.map((n: { id: string }) => n.id);
    const secondIds = second.structuredContent.notes.map((n: { id: string }) => n.id);
    expect(firstIds).not.toEqual(secondIds);
  });

  it("refuses a limit above the maximum", async () => {
    const result = await callTool("list_notes", { limit: 500 });
    expect(result.isError).toBe(true);
  });
});

describe("delete_note", () => {
  it("deletes a note and will not find it again", async () => {
    const created = await callTool("create_note", {
      account: "Karachi Foods",
      kind: "call",
      body: "Delete me.",
    });
    const id = created.structuredContent.note.id;

    const deleted = await callTool("delete_note", { id, confirm: true });
    expect(deleted.isError).toBeFalsy();
    expect(deleted.structuredContent.deletedId).toBe(id);

    const after = await callTool("get_note", { id });
    expect(after.isError).toBe(true);
  });

  it("will not delete without confirm: true", async () => {
    const created = await callTool("create_note", {
      account: "Karachi Foods",
      kind: "call",
      body: "Keep me.",
    });
    const id = created.structuredContent.note.id;

    const attempt = await callTool("delete_note", { id });
    expect(attempt.isError).toBe(true);

    // And the note is still there.
    const still = await callTool("get_note", { id });
    expect(still.isError).toBeFalsy();
  });

  it("reports a second delete as not found rather than succeeding silently", async () => {
    const created = await callTool("create_note", {
      account: "Karachi Foods",
      kind: "call",
      body: "Delete me twice.",
    });
    const id = created.structuredContent.note.id;

    await callTool("delete_note", { id, confirm: true });
    const again = await callTool("delete_note", { id, confirm: true });

    expect(again.isError).toBe(true);
    expect(again.content[0].text).toContain("nothing was deleted");
  });
});

describe("the server keeps no state between requests", () => {
  it("records 20 concurrent notes, each with its own body", async () => {
    // All 20 in flight at once. If a note were held in module scope rather
    // than KV, these requests would interfere with each other — and on a real
    // deploy they would be answered by different copies of the Worker
    // entirely, each with its own empty memory.
    const bodies = Array.from({ length: 20 }, (_, i) => `Concurrent call ${i}.`);

    const created = await Promise.all(
      bodies.map((body) =>
        callTool("create_note", { account: "Concurrency Test", kind: "call", body }),
      ),
    );

    const ids = new Set(created.map((r) => r.structuredContent.note.id));
    expect(ids.size).toBe(20);

    created.forEach((result, i) => {
      expect(result.structuredContent.note.body).toBe(bodies[i]);
    });

    // And a later, separate request can read all 20 back out of the store.
    const listed = await callTool("list_notes", { account: "Concurrency Test", limit: 50 });
    expect(listed.structuredContent.notes).toHaveLength(20);
  });
});
