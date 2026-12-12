/**
 * Step 03's third primitive: one prompt, `summarize_notes`.
 *
 * A tool is chosen by the **model**, a resource is attached by the **app or
 * user**, and a prompt is picked by the **user** — usually from a slash menu.
 * That is the whole reason this file exists separately from `src/index.ts`'s
 * tools: the audience is different. A prompt's text is not read by a person
 * the way a tool description is read by a model; it is *injected as the
 * user's own message*, so it has to read like an instruction the rep would
 * have typed, and it has to tell the model which tools and resources to use.
 *
 * ## Why the argument is `account` and not `tag`
 *
 * The bootcamp README for this step asks for "one prompt, `summarize_notes`
 * (optionally for a tag)". **This server has no tags.** A note, as
 * `src/notes.ts` defines it, carries an `account`, a `kind` from a fixed
 * enum, a `body`, an optional `followUpOn` date and a `createdAt`. There is
 * no free-form label anywhere in the data model, and inventing a `tag`
 * argument that filtered nothing would be worse than deviating: the prompt
 * would offer the user a box whose contents the server could not honour.
 *
 * So the argument is `account`, which is the thing reps actually narrow by
 * and the thing the KV key is built from — from step 04,
 * `org:<orgId>:user:<userId>:note:<account-slug>:<uuid>` — and `kind` is
 * offered as a second optional argument because `list_notes` genuinely
 * filters on it. The completion below reads only the caller's own slice of
 * that keyspace, so one rep's customer list is never suggested to another. `account` is the closest match to the README's
 * intent; `kind` is the closest match to the word "tag" itself, a fixed
 * label attached to each note. NOTES.md records this deviation too, so a
 * reviewer comparing the README with the code finds the reason in both
 * places rather than assuming the requirement was missed.
 *
 * ## Why `kind` is here at all
 *
 * Only because the filter is real. `list_notes` takes `kind` and applies it
 * (`src/notes.ts`, `listNotes`), so a prompt that mentions `kind` leads the
 * model to a call the server can actually serve. The honest detail, carried
 * over from `src/notes.ts`: KV cannot filter by `kind`, because a KV key has
 * one order and the account is already in it. The Worker applies the filter
 * to the page KV returns, which is why a page can come back with fewer
 * matches than `limit`. That is a pagination quirk, not a correctness one —
 * and it is step 05's relational indexes that fix it properly.
 */

import { completable, type GetPromptResult } from "@modelcontextprotocol/server";
import { z } from "zod";

import { MAX_LIMIT, NOTE_KINDS, listNotes, type NoteScope } from "./notes.ts";

/** How many account suggestions to offer at most. The spec allows 100. */
const MAX_COMPLETIONS = 50;

/**
 * Suggests account names the user has actually written notes about.
 *
 * Completion exists to narrow a long list, so this filters by what has been
 * typed rather than returning every account — the same rule
 * `completeNoteId` follows in `src/resources.ts`.
 *
 * The suggestions are the accounts **as they were typed into the notes**, not
 * the slugs from the keys: the user picked this prompt and will read these
 * values, and "Karachi Foods" is the name they know. `listNotes` reads them
 * from key metadata, so this costs one `kv.list` and no `get` per note.
 */
export async function completeAccount(
  kv: KVNamespace,
  scope: NoteScope,
  value: string,
): Promise<string[]> {
  const typed = value.trim().toLowerCase();
  const page = await listNotes(kv, scope, { limit: MAX_LIMIT });

  // A Set, because many notes share one account and a picker should show
  // each account once.
  const accounts = new Set<string>();
  for (const note of page.notes) {
    if (note.account.toLowerCase().startsWith(typed)) accounts.add(note.account);
  }

  return [...accounts].sort((a, b) => a.localeCompare(b)).slice(0, MAX_COMPLETIONS);
}

/**
 * The prompt's arguments. Both optional: picked with neither, it summarises
 * every account, which is the manager's "summarise the week" case.
 *
 * `completable` is applied to the string and `.optional()` to the result of
 * that, not the other way round. The SDK unwraps the optional wrapper before
 * it looks for the completion metadata (`unwrapOptionalSchema`, then
 * `isCompletable`), so `completable(z.string().optional(), …)` attaches the
 * callback to a schema the SDK never checks and silently offers no
 * completions. The order below is the one that works.
 */
export function summarizeNotesArgs(kv: KVNamespace, scope: NoteScope) {
  return z.object({
    account: completable(
      z
        .string()
        .trim()
        .min(1)
        .max(120)
        .describe(
          'The customer account to summarise, for example "Karachi Foods". ' +
            "Omit to summarise notes across every account.",
        ),
      (value) => completeAccount(kv, scope, value),
    ).optional(),
    // No `completable` here: the values are a fixed enum, so a client already
    // has the whole list from the schema and a completion callback would add
    // a round trip to tell it what it knows.
    kind: z
      .enum(NOTE_KINDS)
      .describe(
        "Only summarise notes of this kind. Omit to include every kind.",
      )
      .optional(),
  });
}

/**
 * Builds the messages the prompt expands into.
 *
 * Three things are deliberate:
 *
 *   1. **It names the tools.** `list_notes` with the arguments already filled
 *      in, then `get_note` for anything that needs the full text. A prompt
 *      that said "summarise my notes" and nothing else would leave the model
 *      to rediscover the server, which is the work the prompt exists to save.
 *   2. **It mentions the resources.** `note://{id}` is the same data by a
 *      second route, and saying so lets a host that renders resource links
 *      cite the note it summarised instead of paraphrasing it unsourced.
 *   3. **It asks for the follow-ups.** `followUpOn` is the field a sales
 *      manager acts on, and a summary that drops it is the wrong summary.
 */
export function summarizeNotesMessages(args: {
  account?: string | undefined;
  kind?: string | undefined;
}): GetPromptResult {
  const { account, kind } = args;

  // The filter sentence is built from what was actually supplied, so the
  // model is never handed a dangling "for account undefined".
  const scope =
    account === undefined
      ? "all accounts"
      : `the account "${account}"`;
  const kindClause = kind === undefined ? "" : ` Only include notes of kind "${kind}".`;

  // The exact `list_notes` call, written out. Giving the model the arguments
  // beats describing them.
  const listArgs = [
    account === undefined ? null : `account: "${account}"`,
    kind === undefined ? null : `kind: "${kind}"`,
  ].filter((part) => part !== null);
  const listCall =
    listArgs.length === 0 ? "list_notes" : `list_notes with ${listArgs.join(" and ")}`;

  return {
    description:
      account === undefined
        ? "Summarise the recent account notes"
        : `Summarise the recent notes for ${account}`,
    messages: [
      {
        // `user`, not `assistant`: a prompt is injected as the person's own
        // turn. The user picked it, so it speaks for them.
        role: "user",
        content: {
          type: "text",
          text:
            `Summarise my recent sales notes for ${scope}.${kindClause}\n\n` +
            `Start by calling ${listCall} to see what is there. Keep calling ` +
            `list_notes with cursor set to the nextCursor you were given, ` +
            `until a reply comes back with no nextCursor — that is the only ` +
            `signal that you have seen everything. A page can come back with ` +
            `no notes at all and still carry a nextCursor, because the kind ` +
            `filter is applied after the page is read, so never treat an ` +
            `empty page as the end of the notes or conclude from one that ` +
            `there are no notes.\n\n` +
            `Call get_note for any ` +
            `note whose preview is not enough, or read it at its note://{id} ` +
            `resource — both return the same text, so pick whichever your ` +
            `client shows best, and cite the note id for anything you claim.\n\n` +
            `Then give me:\n` +
            `1. What happened, grouped by account, newest first.\n` +
            `2. Every outstanding follow-up, with its date, soonest first. ` +
            `This is the part I act on, so do not leave one out.\n` +
            `3. Anything that looks stalled — an account with no recent ` +
            `contact, or a follow-up date that has passed.\n\n` +
            `If every page has been followed and there are no notes in ` +
            `scope, say so plainly instead of guessing. Do not invent ` +
            `notes, accounts or dates.`,
        },
      },
    ],
  };
}
