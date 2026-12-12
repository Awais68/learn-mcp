/**
 * Tests for step 03's second way to reach the notes: `note://{id}` resources.
 *
 * Two things are checked that the tool tests cannot cover: the resource
 * surface itself (template, list, read, completion), and the capabilities the
 * server advertises — because a client that is never told the resource list
 * can change has no reason to listen, however correctly we publish the
 * notification.
 *
 * The notification is tested over the wire, not with a spy: a write puts a
 * `notifications/resources/list_changed` frame on its own SSE response, ahead
 * of the tool result, and that is what the last describe block reads. The
 * other delivery path, `subscriptions/listen`, is not served by the installed
 * SDK at all — see the comment at the bottom of `src/index.ts`.
 */

import { beforeEach, describe, expect, it } from "vitest";

// `sendRaw` rather than a bare `SELF.fetch`: this file needs the whole HTTP
// response to read its SSE frames, and from step 04 that response is a 401
// unless the request carries the signed-in user's token.
import { call, callTool, clearNotes, send, sendRaw } from "./mcp.ts";

beforeEach(clearNotes);

/** Creates one note and returns it. */
async function createNote(overrides: Record<string, unknown> = {}) {
  const result = await callTool("create_note", {
    account: "Karachi Foods",
    kind: "call",
    body: "Called Ali. He wants a price list by Friday.",
    ...overrides,
  });
  return result.structuredContent.note as { id: string; account: string };
}

describe("capabilities", () => {
  it("advertises that the resource list can change, and that completions exist", async () => {
    // Read through `initialize` on purpose. The 2026-07-28 revision replaces
    // the handshake with `server/discover`, but the installed SDK (v2.4.0,
    // through agents 0.34.1) negotiates 2025-11-25 and answers
    // `server/discover` with -32601, so `initialize` is the only place this
    // build reports its capabilities. When the dependencies catch up, switch
    // this to `server/discover` — the assertions below do not change.
    const result = await call("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "notes-test", version: "1.0.0" },
    });

    // Set by registering a resource. Without this bit a client has no reason
    // to listen for `notifications/resources/list_changed` at all.
    expect(result.capabilities.resources?.listChanged).toBe(true);
    // Set by the template's `complete` callback.
    expect(result.capabilities.completions).toBeDefined();
    // Still a tools server as well.
    expect(result.capabilities.tools?.listChanged).toBe(true);
  });
});

describe("resources/templates/list", () => {
  it("publishes the note://{id} template", async () => {
    const result = await call("resources/templates/list");
    const uris = result.resourceTemplates.map((t: { uriTemplate: string }) => t.uriTemplate);

    expect(uris).toContain("note://{id}");
  });
});

describe("resources/list", () => {
  it("lists nothing when there are no notes", async () => {
    const result = await call("resources/list");
    expect(result.resources).toEqual([]);
  });

  it("lists one resource per note, titled for a person to choose from", async () => {
    await createNote({ account: "Karachi Foods" });
    await createNote({ account: "Lahore Mart", kind: "visit", body: "Dropped in with samples." });

    const result = await call("resources/list");

    expect(result.resources).toHaveLength(2);

    const titles = result.resources.map((r: { title: string }) => r.title);
    expect(titles.some((t: string) => t.includes("Karachi Foods"))).toBe(true);
    expect(titles.some((t: string) => t.includes("Lahore Mart"))).toBe(true);

    for (const resource of result.resources) {
      expect(resource.uri.startsWith("note://")).toBe(true);
      expect(resource.mimeType).toBe("text/plain");
      // A URI we publish must be parseable: the id's colon has to be encoded.
      expect(() => new URL(resource.uri)).not.toThrow();
      expect(resource.uri).toContain("%3A");
    }
  });
});

describe("resources/read", () => {
  it("returns the same text get_note returns", async () => {
    const note = await createNote();
    const [resource] = (await call("resources/list")).resources;

    const read = await call("resources/read", { uri: resource.uri });
    const tool = await callTool("get_note", { id: note.id });

    expect(read.contents).toHaveLength(1);
    expect(read.contents[0].mimeType).toBe("text/plain");
    expect(read.contents[0].text).toContain("price list by Friday");
    // Three ways to the same data means the same words, not similar ones.
    expect(read.contents[0].text).toBe(tool.content[0].text);
  });

  it("reports a deleted note as resource-not-found", async () => {
    const note = await createNote();
    const [resource] = (await call("resources/list")).resources;
    await callTool("delete_note", { id: note.id, confirm: true });

    const message = await send("resources/read", { uri: resource.uri });

    // A tool answers a bad argument with `isError: true`; a resource read has
    // no such shape, so this is a JSON-RPC error. On 2026-07-28 the code is
    // -32602 with the requested URI echoed in `data`.
    expect(message.result).toBeUndefined();
    expect(message.error.code).toBe(-32602);
    expect(message.error.data).toEqual({ uri: resource.uri });
  });

  it("rejects a URI whose id this server never issued", async () => {
    const message = await send("resources/read", { uri: "note://note-7" });

    expect(message.result).toBeUndefined();
    expect(message.error).toBeDefined();
  });

  it("rejects the raw, unencoded URI before the server ever sees the id", async () => {
    const note = await createNote();

    // What a person would type by hand, with the id's colon left alone. It is
    // not a parseable URI, and the SDK stops it at the door: the read callback
    // in src/resources.ts never runs, so nothing in this server can make this
    // form work. The encoded form below is the only one we publish.
    const message = await send("resources/read", { uri: `note://${note.id}` });

    expect(message.result).toBeUndefined();
    expect(message.error.code).toBe(-32602);
    expect(message.error.data.reason).toBe("invalid_uri");

    // The same note, at the URI the server actually publishes, reads fine.
    const ok = await call("resources/read", {
      uri: `note://${encodeURIComponent(note.id)}`,
    });
    expect(ok.contents[0].text).toContain("price list by Friday");
  });
});

describe("completion/complete", () => {
  it("suggests only the ids matching what has been typed", async () => {
    const karachi = await createNote({ account: "Karachi Foods" });
    await createNote({ account: "Lahore Mart", kind: "email", body: "Sent the terms." });

    const result = await call("completion/complete", {
      ref: { type: "ref/resource", uri: "note://{id}" },
      argument: { name: "id", value: "karachi" },
    });

    expect(result.completion.values).toHaveLength(1);
    expect(decodeURIComponent(result.completion.values[0])).toBe(karachi.id);
  });
});

describe("notifications/resources/list_changed", () => {
  /** The SSE frames of one `tools/call`, in the order they arrived. */
  async function framesOfToolCall(name: string, args: Record<string, unknown>) {
    const response = await sendRaw("tools/call", { name, arguments: args });

    expect(response.headers.get("content-type")).toContain("text/event-stream");

    return (await response.text())
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => JSON.parse(line.slice("data:".length).trim()));
  }

  it("arrives before the result when a note is created", async () => {
    const frames = await framesOfToolCall("create_note", {
      account: "Karachi Foods",
      kind: "call",
      body: "Called Ali about the price list.",
    });

    // The notification first, the result second. A client that reads only the
    // result would still work; one that watches the stream learns its
    // resource list is stale before it even sees the tool's answer.
    expect(frames[0].method).toBe("notifications/resources/list_changed");
    expect(frames.at(-1).result.structuredContent.note.account).toBe("Karachi Foods");
  });

  it("arrives when a note is deleted", async () => {
    const note = await createNote();

    const frames = await framesOfToolCall("delete_note", { id: note.id, confirm: true });

    expect(frames[0].method).toBe("notifications/resources/list_changed");
    expect(frames.at(-1).result.structuredContent.deletedId).toBe(note.id);
  });

  it("does not fire when a write fails", async () => {
    const frames = await framesOfToolCall("delete_note", {
      id: "karachi-foods:00000000-0000-0000-0000-000000000000",
      confirm: true,
    });

    // Nothing changed, so nothing is announced: the only frame is the error
    // result. A notification here would send every client re-listing for no
    // reason.
    expect(frames).toHaveLength(1);
    expect(frames[0].result.isError).toBe(true);
  });
});
