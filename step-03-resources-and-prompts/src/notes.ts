/**
 * The notes store.
 *
 * Why this file exists at all: a tool handler should read like a description
 * of the business action, not like key-juggling. Everything about *how* a note
 * is stored lives here, so `src/index.ts` can stay a readable catalogue of
 * what the server offers.
 *
 * ## Why the notes are in Workers KV and not in a variable
 *
 * The obvious first attempt is `const notes = new Map()` at module scope. It
 * works perfectly on your laptop with one `wrangler dev` process, and then
 * fails the moment the server is real, for three separate reasons:
 *
 *   1. **Many copies.** Cloudflare runs your Worker in hundreds of locations
 *      and starts as many copies ("isolates") as the traffic needs. A rep in
 *      Karachi who calls `create_note` is probably served by a different copy
 *      than the one that answers their next `list_notes`. Each copy has its
 *      own memory, so the second call would see an empty Map.
 *   2. **Copies are disposable.** An idle isolate is evicted without warning,
 *      and a deploy replaces every one of them. Memory is a cache that can
 *      vanish between two messages in the same conversation.
 *   3. **No sessions to hang state on.** The 2026-07-28 MCP spec removed
 *      protocol sessions, so there is no per-client server object to own the
 *      data even in principle. Every request is standalone.
 *
 * KV fixes all three: it is one store that every copy, everywhere, can read
 * and write. The trade-off it asks for is **eventual consistency** — a write
 * can take up to about a minute to be visible in every region. For account
 * notes that is fine, and the cost is worth naming out loud rather than
 * hiding: a rep who writes a note and immediately lists notes from the other
 * side of the world might not see it yet. Business records that cannot
 * tolerate that move to Postgres in step 05.
 *
 * ## The key scheme, and why the account is in the key
 *
 *     note:<account-slug>:<uuid>
 *
 * KV has exactly one way to find many keys at once: scan by key *prefix*.
 * There are no secondary indexes. So anything we want to filter by
 * efficiently has to be part of the key, and `list_notes({ account })`
 * becomes a prefix scan over `note:<account-slug>:` instead of a read of
 * every note in the store.
 *
 * `kind` could not also go in the key (a key has one order), so it is kept in
 * each key's **metadata**, which KV returns inline with the key list. That
 * lets `list_notes` filter and summarise a page without a `get` per note.
 * The honest limitation: the `kind` filter is applied to the page KV returns,
 * so a page can come back with fewer matches than `limit`. Real indexes on
 * several columns at once are what a relational database is for — that is
 * step 05.
 */

import { z } from "zod";

/** The kinds of contact a note can record. An enum, so the model cannot invent a value. */
export const NOTE_KINDS = ["call", "meeting", "email", "visit", "other"] as const;

export type NoteKind = (typeof NOTE_KINDS)[number];

/** The longest `list_notes` page we will build, to keep replies context-sized. */
export const MAX_LIMIT = 50;
export const DEFAULT_LIMIT = 20;

/** How much of the body `list_notes` shows per note before you must `get_note`. */
const PREVIEW_LENGTH = 120;

/** A stored note, exactly as it is returned to the model. */
export const noteSchema = z.object({
  id: z.string().describe("The note's opaque identifier, used with get_note and delete_note."),
  account: z.string().describe("The customer account the note is about."),
  kind: z.enum(NOTE_KINDS).describe("What kind of contact the note records."),
  body: z.string().describe("The note itself, as the sales rep wrote it."),
  followUpOn: z
    .string()
    .nullable()
    .describe("The date to follow up on, as YYYY-MM-DD, or null if none was set."),
  createdAt: z.string().describe("When the note was created, as an ISO 8601 timestamp."),
});

export type Note = z.infer<typeof noteSchema>;

/** The summary of a note that `list_notes` returns: enough to choose, not the whole body. */
export const noteSummarySchema = z.object({
  id: z.string().describe("Pass this to get_note to read the full note."),
  account: z.string().describe("The customer account the note is about."),
  kind: z.enum(NOTE_KINDS).describe("What kind of contact the note records."),
  preview: z
    .string()
    .describe(
      `The first ${PREVIEW_LENGTH} characters of the note body, truncated with "..." ` +
        "when longer. Call get_note for the full text.",
    ),
  followUpOn: z.string().nullable().describe("The follow-up date as YYYY-MM-DD, or null."),
  createdAt: z.string().describe("When the note was created, as an ISO 8601 timestamp."),
});

export type NoteSummary = z.infer<typeof noteSummarySchema>;

/**
 * What we keep in each KV key's metadata.
 *
 * KV returns metadata inline with a key listing, so `list_notes` can build a
 * whole page from one `list` call. The limit is 1024 bytes per key, which is
 * why only a preview of the body goes here and not the body itself.
 */
type NoteMetadata = {
  account: string;
  kind: NoteKind;
  preview: string;
  followUpOn: string | null;
  createdAt: string;
};

const KEY_PREFIX = "note:";

/**
 * Turns an account name into the key-safe slug used in the key.
 *
 * Two names that differ only in case, spacing or punctuation ("Karachi
 * Foods", "karachi  foods.") must land on the same prefix, or filtering by
 * account would silently miss notes.
 */
export function accountSlug(account: string): string {
  const slug = account
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  // An account of only punctuation would slug to "" and break the key shape.
  return slug === "" ? "unnamed" : slug;
}

/**
 * The shape of an id this server issues: `<account-slug>:<uuid>`.
 *
 * Checked before the id is ever concatenated into a KV key. An id arrives as
 * model-supplied text, and text that is pasted into a key without a shape
 * check is how one caller reads or deletes a key it was never given. Here the
 * blast radius is small, but the habit is the point (step 16 revisits it).
 */
const ID_PATTERN = /^[a-z0-9-]{1,64}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isValidNoteId(id: string): boolean {
  return ID_PATTERN.test(id);
}

/** The id a model passes around, derived from the KV key. */
function idFromKey(key: string): string {
  return key.slice(KEY_PREFIX.length);
}

function keyFromId(id: string): string {
  return `${KEY_PREFIX}${id}`;
}

/**
 * Shortens a body to one line for the key's metadata.
 *
 * The truncation marker is three ASCII dots rather than a "…" character on
 * purpose: KV sends metadata in an HTTP header, and workerd logs a warning
 * for any non-ASCII byte in a header value. It still round-trips correctly as
 * UTF-8, so a note written in Urdu or containing an em dash is stored and read
 * back intact — but there is no reason for this function to add a warning of
 * its own.
 */
function previewOf(body: string): string {
  const oneLine = body.replace(/\s+/g, " ").trim();
  return oneLine.length <= PREVIEW_LENGTH
    ? oneLine
    : `${oneLine.slice(0, PREVIEW_LENGTH - 3)}...`;
}

/**
 * Validates a `YYYY-MM-DD` date and rejects impossible days.
 *
 * A regex alone accepts 2026-02-31. Round-tripping through `Date` is what
 * actually catches it, which is why this is a function and not just a pattern
 * in the schema.
 */
export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === value;
}

/**
 * Renders one note as the text a person reads.
 *
 * Both `get_note` and the `note://` resource return this, on purpose: step 03
 * is about three ways to reach the *same* data, so the words must not drift
 * between them. A host that attaches a note as a resource and a model that
 * calls the tool see the same note, byte for byte.
 */
export function formatNoteText(note: Note): string {
  const header =
    `[${note.kind}] ${note.account}, ${note.createdAt.slice(0, 10)}` +
    (note.followUpOn === null ? "" : ` (follow up ${note.followUpOn})`);

  return `${header}\n\n${note.body}`;
}

/** Writes a new note and returns it. The id is generated here, never accepted as input. */
export async function createNote(
  kv: KVNamespace,
  input: { account: string; kind: NoteKind; body: string; followUpOn?: string | undefined },
): Promise<Note> {
  const note: Note = {
    id: `${accountSlug(input.account)}:${crypto.randomUUID()}`,
    account: input.account,
    kind: input.kind,
    body: input.body,
    followUpOn: input.followUpOn ?? null,
    createdAt: new Date().toISOString(),
  };

  const metadata: NoteMetadata = {
    account: note.account,
    kind: note.kind,
    preview: previewOf(note.body),
    followUpOn: note.followUpOn,
    createdAt: note.createdAt,
  };

  await kv.put(keyFromId(note.id), JSON.stringify(note), { metadata });

  return note;
}

/** Reads one note, or null if there is no note with that id. */
export async function getNote(kv: KVNamespace, id: string): Promise<Note | null> {
  if (!isValidNoteId(id)) return null;

  const raw = await kv.get(keyFromId(id), "json");
  if (raw === null) return null;

  // The stored shape is parsed rather than trusted: a note written by an
  // older version of this Worker may not match today's schema.
  const parsed = noteSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Deletes a note. Returns the note that was deleted, or null if it did not exist. */
export async function deleteNote(kv: KVNamespace, id: string): Promise<Note | null> {
  const existing = await getNote(kv, id);
  if (existing === null) return null;

  await kv.delete(keyFromId(id));
  return existing;
}

export type ListResult = {
  notes: NoteSummary[];
  /** Pass back as `cursor` to get the next page, or null when this is the last page. */
  nextCursor: string | null;
  /** How many keys KV scanned for this page, before the `kind` filter. */
  scanned: number;
};

/**
 * Lists notes, newest first is NOT guaranteed: KV lists keys in lexicographic
 * order, and a UUID carries no time. The summaries are therefore sorted by
 * `createdAt` **within the page** before being returned, and the honest story
 * is that cross-page ordering needs a database (step 05).
 */
export async function listNotes(
  kv: KVNamespace,
  options: { account?: string | undefined; kind?: NoteKind | undefined; limit: number; cursor?: string | undefined },
): Promise<ListResult> {
  const prefix =
    options.account === undefined
      ? KEY_PREFIX
      : `${KEY_PREFIX}${accountSlug(options.account)}:`;

  const page = await kv.list<NoteMetadata>({
    prefix,
    limit: options.limit,
    ...(options.cursor === undefined ? {} : { cursor: options.cursor }),
  });

  const notes: NoteSummary[] = [];
  for (const key of page.keys) {
    const metadata = key.metadata;
    // A key with no metadata predates this format; skip it rather than guess.
    if (metadata === undefined) continue;
    if (options.kind !== undefined && metadata.kind !== options.kind) continue;

    notes.push({
      id: idFromKey(key.name),
      account: metadata.account,
      kind: metadata.kind,
      preview: metadata.preview,
      followUpOn: metadata.followUpOn,
      createdAt: metadata.createdAt,
    });
  }

  notes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    notes,
    nextCursor: page.list_complete ? null : page.cursor,
    scanned: page.keys.length,
  };
}
