/**
 * Step 03: the same notes, reached a second way — as resources.
 *
 * A tool is chosen by the **model**. A resource is chosen by the **app or the
 * person**: the host lists what the server has, the user picks one, and its
 * text is attached to the conversation. Nothing about a resource asks the
 * model to decide anything, which is exactly why reference data belongs here
 * and actions belong in a tool.
 *
 * So this file adds no new data and no new storage. It publishes the notes
 * from `src/notes.ts` at an address — `note://{id}` — and `src/index.ts`
 * keeps the four tools exactly as step 02 left them.
 *
 * Three things are worth reading the comments for:
 *
 *   1. **Why the published URI carries `%3A`.** A note id is
 *      `karachi-foods:<uuid>`, and in `note://<id>` that colon is where a URL
 *      parser expects a port. See `noteUri` below.
 *   2. **How a miss is reported.** A tool returns `isError: true` with advice
 *      (step 02's rule). A resource read has no such shape, so it throws.
 *   3. **Why the list is capped.** `resources/list` has a cursor on the wire,
 *      but the SDK's list callback is handed no cursor, so this returns one
 *      page of the newest notes and leaves paging to `list_notes`.
 *
 * ## Step 04: resources are scoped too
 *
 * It is easy to lock the tools down and forget this file, and that would be
 * the whole breach: `resources/list`, `resources/read` and the completion
 * callback are three more ways to reach the same notes, and a host calls
 * them without the model deciding anything. So every function here takes the
 * caller's `NoteScope` and passes it to `src/notes.ts`, which builds the key
 * from it. The template itself is built per request, in `createServer`,
 * closed over that request's caller — never over a module-level default.
 *
 * Concretely, for a caller who is not the owner:
 *
 *   - `resources/list` shows only their own notes, so a picker never offers
 *     another rep's;
 *   - `resources/read` on a `note://` URI copied from somebody else answers
 *     "not found", the same answer an invented id gets;
 *   - completion suggests only ids they already have, so the feature cannot
 *     be used to enumerate the store.
 */

import {
  ResourceNotFoundError,
  ResourceTemplate,
  type ListResourcesResult,
  type ReadResourceResult,
} from "@modelcontextprotocol/server";

import {
  MAX_LIMIT,
  formatNoteText,
  getNote,
  isValidNoteId,
  listNotes,
  type NoteScope,
} from "./notes.ts";

/** The URI pattern every note is published at. */
export const NOTE_URI_TEMPLATE = "note://{id}";

/** How many completion suggestions to offer at most. The spec allows 100. */
const MAX_COMPLETIONS = 50;

/**
 * Builds the URI for one note id.
 *
 * A note id looks like `karachi-foods:9f1e0c2a-…`. Dropped into
 * `note://<id>` the colon is read as the start of a port, and
 * `new URL("note://karachi-foods:9f1e…")` throws *Invalid URL* — so a host
 * could not even parse what we published. Percent-encoding the id fixes it:
 * `note://karachi-foods%3A9f1e…` parses, and it is the same string RFC 6570
 * expansion of `{id}` produces, so the template and the listing agree.
 *
 * Everything we hand out is encoded, which means that is the form clients
 * send back. `noteIdFromUri` decodes it again.
 */
export function noteUri(id: string): string {
  return `note://${encodeURIComponent(id)}`;
}

/**
 * The note id from a filled-in `note://{id}` URI.
 *
 * The SDK's template matcher does not decode what it captures, so this does.
 *
 * It cannot rescue the raw, unencoded form: a client that sends
 * `note://karachi-foods:<uuid>` never reaches this function, because the SDK
 * parses the URI first and answers `-32602` with
 * `data.reason: "invalid_uri"` (a test pins that). Only the encoded form,
 * which is the only form we publish, gets here.
 */
function noteIdFromUri(idVariable: string | string[]): string {
  const raw = Array.isArray(idVariable) ? (idVariable[0] ?? "") : idVariable;
  try {
    return decodeURIComponent(raw);
  } catch {
    // A stray "%" would make decoding throw. Hand back the original so the
    // caller rejects it as a malformed id rather than failing on a decode.
    return raw;
  }
}

/** One page of *this caller's* notes, as resources a host can list and the user can attach. */
export async function listNoteResources(
  kv: KVNamespace,
  scope: NoteScope,
): Promise<ListResourcesResult> {
  const page = await listNotes(kv, scope, { limit: MAX_LIMIT });

  return {
    resources: page.notes.map((note) => ({
      uri: noteUri(note.id),
      // `name` is the programmatic handle; `title` is what a person reads in
      // the host's resource picker, so it names the account, not the id.
      name: note.id,
      title: `${note.account} (${note.kind}, ${note.createdAt.slice(0, 10)})`,
      description:
        note.preview +
        (note.followUpOn === null ? "" : ` [follow up ${note.followUpOn}]`),
      mimeType: "text/plain",
    })),
  };
}

/** Reads one of this caller's notes by the id captured from its URI. */
export async function readNoteResource(
  kv: KVNamespace,
  scope: NoteScope,
  uri: URL,
  idVariable: string | string[],
): Promise<ReadResourceResult> {
  const id = noteIdFromUri(idVariable);

  // A tool would answer a bad id with `isError: true` and a sentence telling
  // the model what to send instead. `resources/read` has no result shape for
  // that, and no model to advise: the host asked for a specific address and
  // either gets its contents or an error. So both a malformed id and a
  // deleted note throw ResourceNotFoundError, which the SDK puts on the wire
  // as -32602 with `data: { uri }`.
  if (!isValidNoteId(id)) {
    throw new ResourceNotFoundError(uri.href, `"${id}" is not a note id this server issues.`);
  }

  const note = await getNote(kv, scope, id);

  // `getNote` looked under this caller's own prefix, so this covers both "no
  // such note" and "that note is somebody else's" — and says the same thing
  // either way, on purpose.
  if (note === null) {
    throw new ResourceNotFoundError(uri.href, `No note with id "${id}" exists.`);
  }

  return {
    contents: [
      {
        uri: uri.href,
        mimeType: "text/plain",
        // The same text `get_note` returns. See `formatNoteText`.
        text: formatNoteText(note),
      },
    ],
  };
}

/**
 * Suggests note ids for the `{id}` variable as the user types.
 *
 * Filtered by what they have typed so far, not the whole list: completion is
 * there to narrow a long list, and returning every id regardless of the
 * prefix would make the feature useless on an account with hundreds of notes.
 */
export async function completeNoteId(
  kv: KVNamespace,
  scope: NoteScope,
  value: string,
): Promise<string[]> {
  const typed = noteIdFromUri(value).toLowerCase();
  const page = await listNotes(kv, scope, { limit: MAX_LIMIT });

  return page.notes
    .filter((note) => note.id.toLowerCase().startsWith(typed))
    // Suggest the encoded form, because that is what belongs in the URI.
    .map((note) => encodeURIComponent(note.id))
    .slice(0, MAX_COMPLETIONS);
}

/**
 * The `note://{id}` template, with its list and completion callbacks.
 *
 * Built per request and closed over that request's caller, which is what
 * makes both callbacks scoped: the SDK invokes them later, with no caller of
 * their own to consult.
 */
export function noteResourceTemplate(
  kv: KVNamespace,
  scope: NoteScope,
): ResourceTemplate {
  return new ResourceTemplate(NOTE_URI_TEMPLATE, {
    list: () => listNoteResources(kv, scope),
    complete: {
      id: (value) => completeNoteId(kv, scope, value),
    },
  });
}
