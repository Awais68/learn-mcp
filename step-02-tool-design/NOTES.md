# Step 02 notes — Designing Good Tools

**Live server:** https://learn-mcp-step-02.asnexatechnologies.workers.dev/mcp

Worker: `learn-mcp-step-02`. KV namespace binding: `NOTES`.

## What this step builds

Four tools over a notes store in Workers KV, replacing step 01's `greet` and
`get_time` demos:

| Tool | Does | Annotations |
| --- | --- | --- |
| `list_notes` | Lists notes with previews; filters by `account` and `kind`; pages with a cursor | `readOnlyHint: true` |
| `get_note` | Reads one note in full by id | `readOnlyHint: true`, `idempotentHint: true` |
| `create_note` | Records a new note (`account`, `kind`, `body`, optional `followUpOn`) | `destructiveHint: false`, `idempotentHint: false` |
| `delete_note` | Permanently deletes one note; requires `confirm: true` | **`destructiveHint: true`** |

Files:

- `src/index.ts` — the four tools: names, descriptions, schemas, annotations
- `src/notes.ts` — the KV store, the key scheme, and why KV and not memory
- `src/tools/do-note-stuff.ts` — the deliberately bad tool (off by default)
- `TOOL-DESIGN-COMPARISON.md` — the before/after write-up
- `test/notes.test.ts` — 20 tests through `/mcp` inside workerd

## Setting up the KV namespace

```bash
cd step-02-tool-design

# The namespace wrangler deploy writes to.
npx wrangler kv namespace create NOTES

# A second, throwaway namespace for `wrangler dev` and the tests, so local
# experiments never touch deployed data.
npx wrangler kv namespace create NOTES --preview
```

Each command prints an id. Put both in `wrangler.jsonc`:

```jsonc
"kv_namespaces": [
  {
    "binding": "NOTES",
    "id": "<id from the first command>",
    "preview_id": "<id from the --preview command>"
  }
]
```

Then regenerate the types, so `env.NOTES` exists for TypeScript:

```bash
npx wrangler types --strict-vars=false
```

(`--strict-vars=false` keeps `vars` typed as `string` rather than as the literal
value currently in the config, which would make `env.ENABLE_BAD_TOOL === "true"`
a type error.)

## Why the notes are in KV and not in a variable

A `Map` at module scope passes every local test and then loses data in
production, for three separate reasons:

1. **Many copies.** Cloudflare runs the Worker in hundreds of locations and
   starts as many isolates as the traffic needs. The `create_note` call and the
   `list_notes` call that follows it are very likely served by different copies,
   and each copy has its own memory.
2. **Copies are disposable.** An idle isolate is evicted without warning, and a
   deploy replaces every one of them. Memory is a cache that can disappear
   between two messages in one conversation.
3. **No sessions to hang state on.** The 2026-07-28 spec removed protocol
   sessions, so there is no per-client server object to own the data even in
   principle. Every request stands alone.

KV is one store every copy can read. What it asks for in exchange is
**eventual consistency**, and I saw that live while seeding test data: a
`list_notes` immediately after a `delete_note` still showed the deleted note,
and the same call about twenty seconds later did not. Fine for account notes;
not fine for stock levels or money, which is why business records move to
Postgres in step 05.

## The key scheme

```
note:<account-slug>:<uuid>
```

KV's only way to find many keys at once is a prefix scan — there are no
secondary indexes. So `account` is part of the key, which makes
`list_notes({ account })` a native prefix scan rather than a read of every
note. `kind` cannot also be in the key (a key has one order), so it lives in
the key's **metadata**, which KV returns inline with a key listing. That lets
`list_notes` build a whole page from one `list` call with no `get` per note.

The honest limitation: the `kind` filter is applied to the page KV returns, so
a page can come back with fewer matches than `limit`. Indexing several columns
at once is what a relational database is for — step 05.

## Things worth remembering

- **`env` does not reach the server factory.** `createMcpHandler` from `agents`
  calls its factory with a *protocol* context, and ignores the `env` argument
  passed to `fetch`. The KV binding comes from `import { env } from
  "cloudflare:workers"` instead, which keeps the handler built once at module
  scope.
- **Two kinds of "bad id", two messages.** A malformed id means the model
  invented one; a well-formed id that is missing means the note is gone. One
  generic error would leave the model guessing which.
- **The schema cannot catch everything.** `.length(10)` accepts `2026-02-31`.
  A real calendar check happens in the handler and comes back as
  `isError: true` with the fix named.
- **`compatibility_date` is `2026-11-29`, not today.** The pinned `workerd`
  build rejects a date newer than its own release, which breaks the test
  runner. Bump it together with `wrangler`.
- **KV metadata rides in an HTTP header,** so non-ASCII in a preview logs a
  warning (it still round-trips as UTF-8). The truncation marker is `...`
  rather than `…` for that reason.

## Client testing

- Claude: `claude.png`
- ChatGPT: `chatgpt.png`

Test prompts used: see the five in the "tool selection" list below.

1. "What do we have on Karachi Foods?" → `list_notes({ account: "Karachi Foods" })`
2. "Log that I called Ali at Karachi Foods — he wants a price list by Friday." → `create_note`
3. "Show me just the store visits." → `list_notes({ kind: "visit" })`
4. "Read me the full note about the Lahore Mart meeting." → `list_notes` then `get_note`
5. "Delete the voicemail note for Islamabad Grocers." → `list_notes`, then `delete_note` **after asking me**

### Results

| # | Claude | ChatGPT |
| --- | --- | --- |
| 1 | | |
| 2 | | |
| 3 | | |
| 4 | | |
| 5 | | |

_(Fill these in as you run them, and note any call the model got wrong first time.)_

## Bad-vs-good experiment

Set `"ENABLE_BAD_TOOL": "true"` in `wrangler.jsonc`, redeploy, and run prompts
1 and 5 again with `do_note_stuff` also available. Record which tool was chosen,
how many attempts it took, and whether the delete asked first. Then set it back
to `"false"` and redeploy.

_(Findings:)_
