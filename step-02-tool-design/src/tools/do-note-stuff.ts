/**
 * THE BAD VERSION. Do not copy this into anything real.
 *
 * This file exists for one reason: so you can put a badly designed tool and a
 * well designed tool in front of the same model, ask the same question, and
 * watch what happens. It is the "before" half of this step's before/after
 * artifact — the write-up is in `TOOL-DESIGN-COMPARISON.md`.
 *
 * `do_note_stuff` does everything the four good tools in `src/index.ts` do.
 * It is strictly more capable and strictly worse, and every single difference
 * is in the metadata the model reads, not in the code that runs:
 *
 *   - **The name says nothing.** "do_note_stuff" names a noun and a vibe. The
 *     model has to guess whether it reads, writes or deletes.
 *   - **There is no description.** The model's only clue is the name.
 *   - **The schema is a bag of strings.** `action` is a free string rather
 *     than an enum, so "delete", "remove", "del", "DELETE" and "deleteNote"
 *     are all equally plausible, and only one of them works.
 *   - **Nothing is required, and nothing is described.** Every field is
 *     optional, so a call with no arguments at all passes validation and
 *     fails at run time instead.
 *   - **There are no annotations.** A host cannot tell that this tool can
 *     permanently delete data, so it cannot ask the user before it does.
 *     This is the dangerous one: the whole permission prompt disappears.
 *   - **One tool, four jobs.** Even a model that guesses the action right
 *     cannot be stopped from reading when it meant to delete.
 *   - **Errors throw.** A thrown error reaches the model as a protocol
 *     failure with no instructions, so its next attempt is another guess.
 *
 * It is registered only when `ENABLE_BAD_TOOL=true`, so it cannot compete
 * with the real tools unless you deliberately switch it on.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { createNote, deleteNote, getNote, listNotes } from "../notes.ts";

// Loose on purpose: free-text action, nothing required, nothing described.
const badInput = z.object({
  action: z.string().optional(),
  data: z.string().optional(),
  id: z.string().optional(),
  extra: z.string().optional(),
});

export function registerBadlyDesignedTool(server: McpServer, env: Env): void {
  server.registerTool(
    "do_note_stuff",
    {
      // No title, no description, no annotations — exactly the point.
      inputSchema: badInput,
    },
    async ({ action, data, id, extra }) => {
      // Note how much of this handler is spent guessing what the caller
      // meant. In the good design, the schema already answered all of it.
      switch (action) {
        case "list": {
          const result = await listNotes(env.NOTES, { limit: 20 });
          return { content: [{ type: "text", text: JSON.stringify(result.notes) }] };
        }

        case "get": {
          // Throws instead of returning a recoverable error.
          if (id === undefined) throw new Error("missing id");
          const note = await getNote(env.NOTES, id);
          if (note === null) throw new Error("not found");
          return { content: [{ type: "text", text: JSON.stringify(note) }] };
        }

        case "create": {
          if (data === undefined) throw new Error("missing data");
          // `extra` is the account, maybe, if the caller guessed that too.
          const note = await createNote(env.NOTES, {
            account: extra ?? "unknown",
            kind: "other",
            body: data,
          });
          return { content: [{ type: "text", text: JSON.stringify(note) }] };
        }

        case "delete": {
          // No confirmation, no destructiveHint, no second thought.
          if (id === undefined) throw new Error("missing id");
          const deleted = await deleteNote(env.NOTES, id);
          return { content: [{ type: "text", text: deleted === null ? "nothing" : "ok" }] };
        }

        default:
          throw new Error("bad action");
      }
    },
  );
}
