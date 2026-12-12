/**
 * Tests for step 03's third primitive: the `summarize_notes` prompt.
 *
 * Like the resource tests, these go over the wire through `/mcp`, because the
 * contract worth testing is what a client sees: the advertised capability,
 * the argument list, the expanded messages and the completion values.
 *
 * Note for anyone comparing this with the bootcamp README: the README asks
 * for an optional **tag** argument, and this server's notes have no tags, so
 * the arguments are `account` and `kind`. The reason is at the top of
 * `src/prompts.ts` and in NOTES.md; the tests below assert the shape the code
 * actually ships.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { call, callTool, clearNotes } from "./mcp.ts";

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

/** The text of a prompt's single user message. */
function messageText(result: any): string {
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0].role).toBe("user");
  return result.messages[0].content.text as string;
}

describe("capabilities", () => {
  it("advertises that the prompt list can change", async () => {
    // Through `initialize` for the same reason the resource tests use it: the
    // installed SDK negotiates 2025-11-25 and answers `server/discover` with
    // -32601. See the comment in test/resources.test.ts.
    const result = await call("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "notes-test", version: "1.0.0" },
    });

    expect(result.capabilities.prompts?.listChanged).toBe(true);
  });
});

describe("prompts/list", () => {
  it("publishes summarize_notes with both arguments optional", async () => {
    const result = await call("prompts/list");
    const prompt = result.prompts.find((p: { name: string }) => p.name === "summarize_notes");

    expect(prompt).toBeDefined();
    expect(prompt.title).toBe("Summarize my notes");

    // The argument list is what a client renders in its slash menu, so the
    // names and the optionality are part of the contract, not an internal
    // detail. `tag` is deliberately absent: this server has no tags.
    const args = Object.fromEntries(
      prompt.arguments.map((a: { name: string; required?: boolean }) => [a.name, a.required ?? false]),
    );
    expect(args).toEqual({ account: false, kind: false });
  });
});

describe("prompts/get", () => {
  // One test, not two: "no arguments at all" and "the account argument
  // omitted" are the same request on the wire — both arguments are optional,
  // so an absent `arguments` object and an empty one expand identically.
  it("summarises every account when the arguments are omitted", async () => {
    await createNote();

    const result = await call("prompts/get", { name: "summarize_notes" });
    const text = messageText(result);

    expect(text).toContain("all accounts");
    // A bare run must not leave a filter dangling in the text.
    expect(text).not.toContain("undefined");
    // The model is told which tool to start with, unfiltered.
    expect(text).toContain("calling list_notes to see");
  });

  it("narrows to one account, and fills that account into the list_notes call", async () => {
    await createNote();

    const result = await call("prompts/get", {
      name: "summarize_notes",
      arguments: { account: "Karachi Foods" },
    });
    const text = messageText(result);

    expect(result.description).toBe("Summarise the recent notes for Karachi Foods");
    expect(text).toContain('the account "Karachi Foods"');
    expect(text).toContain('list_notes with account: "Karachi Foods"');
  });

  it("passes kind through as a second filter", async () => {
    await createNote();

    const result = await call("prompts/get", {
      name: "summarize_notes",
      arguments: { account: "Karachi Foods", kind: "call" },
    });
    const text = messageText(result);

    expect(text).toContain('Only include notes of kind "call"');
    expect(text).toContain('list_notes with account: "Karachi Foods" and kind: "call"');
  });

  it("tells the model to exhaust nextCursor and not to trust an empty page", async () => {
    // The pagination quirk this guards: `kind` is filtered in the Worker
    // after KV returns the page (src/notes.ts, listNotes), so a page can be
    // empty and still carry a nextCursor. A model that stopped at the first
    // empty page would report "no notes" for an account that has them, which
    // is the one way this prompt can produce a confidently wrong answer.
    const result = await call("prompts/get", { name: "summarize_notes" });
    const text = messageText(result);

    // Follow the cursor until it is gone...
    expect(text).toContain("cursor set to the nextCursor");
    expect(text).toContain("until a reply comes back with no nextCursor");
    // ...and never read an empty page as the end, or as "no notes".
    expect(text).toContain("never treat an empty page as the end");
    expect(text).toContain("conclude from one that there are no notes");
  });

  it("points the model at the resources as well as the tools", async () => {
    const result = await call("prompts/get", { name: "summarize_notes" });
    const text = messageText(result);

    // The point of the prompt is that it names the server's own surface.
    expect(text).toContain("get_note");
    expect(text).toContain("note://{id}");
    // And that it asks for the field a manager acts on.
    expect(text).toContain("follow-up");
  });

  it("rejects a kind outside the enum", async () => {
    const message = await call("prompts/get", {
      name: "summarize_notes",
      arguments: { account: "Karachi Foods", kind: "smoke signal" },
    }).then(
      () => null,
      (error: Error) => error.message,
    );

    expect(message).not.toBeNull();
  });
});

describe("completion/complete", () => {
  it("suggests only the accounts matching what has been typed", async () => {
    await createNote({ account: "Karachi Foods" });
    await createNote({ account: "Lahore Mart", kind: "email", body: "Sent the terms." });

    const result = await call("completion/complete", {
      ref: { type: "ref/prompt", name: "summarize_notes" },
      argument: { name: "account", value: "kar" },
    });

    expect(result.completion.values).toEqual(["Karachi Foods"]);
  });

  it("offers each account once, however many notes it has", async () => {
    await createNote({ account: "Karachi Foods" });
    await createNote({ account: "Karachi Foods", kind: "visit", body: "Dropped in." });
    await createNote({ account: "Lahore Mart", kind: "email", body: "Sent the terms." });

    const result = await call("completion/complete", {
      ref: { type: "ref/prompt", name: "summarize_notes" },
      argument: { name: "account", value: "" },
    });

    // Also the regression guard for the one subtle thing in src/prompts.ts:
    // `completable` has to wrap the string and `.optional()` go outside it.
    // Wrapped the other way round the SDK finds no completer and this comes
    // back empty rather than wrong, which is easy to miss by hand.
    expect(result.completion.values).toEqual(["Karachi Foods", "Lahore Mart"]);
  });

  it("returns nothing for the enum argument, which needs no round trip", async () => {
    await createNote();

    const result = await call("completion/complete", {
      ref: { type: "ref/prompt", name: "summarize_notes" },
      argument: { name: "kind", value: "c" },
    });

    // The enum is already in the schema the client holds.
    expect(result.completion.values).toEqual([]);
  });
});
