# Step 03 notes — Resources and Prompts

**Live server:** _(filled in after deploy)_

Worker: `learn-mcp-step-03`. KV namespace binding: `NOTES`. Server identity:
`stockroom-notes` 0.3.0.

## What this step adds

Step 02 had tools only. This step adds the other two primitives on top of the
same KV store, so one note is now reachable three ways: as tool output, as an
attachable resource, and inside a prompt the user runs.

| Feature | Primitive | Added here |
| --- | --- | --- |
| `note://{id}` | Resource template | `resources/list`, `resources/read` |
| `summarize_notes` | Prompt | Arguments `account` and `kind`, both optional |
| Note id suggestions | Completion | On the resource template's `{id}` |
| Account suggestions | Completion | On the prompt's `account` argument |
| List-changed notice | Notification | Sent on create and delete |

Files:

- `src/resources.ts` — the URI scheme, the listing, the read, the id completion
- `src/prompts.ts` — the one prompt, its arguments, and its message text
- `src/index.ts` — registration, and the two notification paths
- `src/notes.ts` — unchanged from step 02: the KV store and the key scheme
- `test/resources.test.ts` — 12 tests, `test/prompts.test.ts` — 11 tests
- `test/notes.test.ts` — 20 tests, carried over

43 tests total, all through `/mcp` inside workerd.

## Why MCP prompts are rarely used today

The three primitives differ by who is in control. The model picks a tool. The
app or the user attaches a resource. The user picks a prompt, usually from a
slash menu.

That last one is the problem. A prompt only ever fires if a person goes
looking for it. They have to know the menu exists, open it, find the entry and
choose it. Nothing in the model's own reasoning can reach a prompt. So a
server author who wants their work to actually get used ships tools, and the
prompt list stays empty.

The primitive is still the only place where the server writes the *user's own
turn*. That is genuinely useful — `summarize_notes` injects a message the rep
would have had to type, with the tool names and the pagination rule already in
it. But the user has to ask for it first, and most of them never do.

Prompts are still in the 2026-07-28 spec. The direction of travel is skills.

## How a skill over MCP differs

Four differences, and all four favour skills:

- **Who picks it.** The model does, from the skill's description, the same way
  it picks a tool. Nobody has to find a menu.
- **When it loads.** A skill loads progressively, at the moment it is needed.
  A prompt is injected whole, the instant it is selected, whether or not the
  work turns out to need all of it.
- **What it can carry.** A skill carries a procedure, reference files and
  scripts. A prompt carries one array of messages, and that is the ceiling.
- **How far it travels.** A skill shows up wherever the server's tools show
  up. A prompt needs the host to render a prompt menu, and not every host
  does. The client testing below is where that shows.

Step 10 builds skills over MCP, including per-company ones.

## Tool, resource or prompt? — the audit

| Feature | Primitive | Who controls it | Why this one |
| --- | --- | --- | --- |
| `list_notes` | Tool | Model | The model has to decide to search, and it needs filters and a cursor. A resource cannot take arguments. |
| `get_note` | Tool | Model | The model fetches full text mid-reasoning, without a person in the loop. |
| `create_note` | Tool | Model | It writes. Resources are read-only by definition. |
| `delete_note` | Tool | Model | It writes, destructively. `destructiveHint: true` is the point of it being a tool: the host can gate it. |
| `note://{id}` read | Resource | App or user | The user picks a note to put in front of the model. No reasoning needed to choose it, so no tool call needed either. |
| Resource listing | Resource | App or user | It fills the host's picker. Without the `list` callback the user would need to know an id already. |
| `summarize_notes` | Prompt | User | It authors the user's turn. Nothing else can do that. |
| `{id}` completion | Completion | App, as the user types | It narrows a long list of ids to what has been typed. |
| `account` completion | Completion | App, as the user types | Suggests accounts as they were typed into notes, not the slugs from keys, because the user reads these. |

### What should move

Nothing. One thing looks like it should, so here is the reasoning rather than
just the verdict.

`get_note` and the `note://{id}` resource return the same text. That reads
like duplication to collapse. It is not. They serve different callers:
`get_note` is for the model, deciding on its own that it needs the full note;
the resource is for the person, choosing a note to attach before the model has
said anything. Drop the tool and the model cannot read a note it found by
itself. Drop the resource and the user cannot hand one over. Two routes to one
piece of data is the right shape here.

The prompt stays a prompt even though a skill would reach more clients,
because the step is about learning the primitive. Step 10 is where the skill
version belongs.

## Deviations and quirks

### The README asks for `tag`; the arguments are `account` and `kind`

The bootcamp README asks for `summarize_notes` with an optional `tag`
argument. This server's notes have no tags. A note carries an `account`, a
`kind` from a fixed enum, a `body`, an optional `followUpOn` and a
`createdAt`. There is no free-form label in the data model at all.

So the argument is `account`, which is what reps actually narrow by and what
the KV key is built from. `kind` is offered as a second optional argument,
because it is a fixed label on a note and because `list_notes` really does
filter on it. A `tag` box the server could not honour would be worse than the
deviation: it would promise the user a filter and ignore it.

The reason is also at the top of `src/prompts.ts` and in a comment at the
registration site, so a reviewer finds it wherever they look first.

### The colon in a note id forced percent-encoding

A note id looks like `karachi-foods:9f1e0c2a-…`. Dropped straight into
`note://<id>`, the colon is read as the start of a port number, and
`new URL("note://karachi-foods:9f1e…")` throws *Invalid URL*. A host could not
parse what we published.

Percent-encoding fixes it: `note://karachi-foods%3A9f1e…` parses, and it is
also exactly what RFC 6570 expansion of `{id}` produces, so the template and
the listing agree. Everything handed out is encoded, which means that is the
only form clients send back, and `noteIdFromUri` decodes it again.

The raw form never reaches the handler. The SDK parses the URI first and
answers `-32602` with `data.reason: "invalid_uri"`. A test pins that, so the
behaviour is recorded rather than assumed.

### The list-changed notice reaches one client, not all of them

There are two ways to say the resource list changed, and they reach different
people.

`ctx.mcpReq.notify` writes `notifications/resources/list_changed` onto *this
request's* own SSE stream. So the client that just created or deleted a note
hears about it. That is the path this step uses.

`handler.notify.resourcesChanged()` is the broadcast path. It publishes onto a
separate `subscriptions/listen` stream. The installed SDK negotiates 2025-11-25
and answers `subscriptions/listen` with "Method not found", so no client is
holding that stream and nothing is being dropped.

Why that is fine here: the only client that needs to re-list is the one that
just changed the list. A second client watching the same notes in real time is
a problem for a later step, not this one.

### `server/discover` is in the spec; the SDK still answers `initialize`

The 2026-07-28 spec removed the `initialize` handshake in favour of
`server/discover`. SDK v2.4.0 answers `server/discover` with `-32601`, so the
capability tests go through `initialize` instead.

The assertions themselves do not change when the SDK catches up — only the
method name does. Both test files say so in a comment at the call site.

### `compatibility_date` must not be in the future

Step 02's note gave the wrong reason for this, so here is the checked one.
Miniflare's `validateCompatibilityDate` compares `compatibility_date` against
**today's system clock**, not the pinned `workerd` build. Any date ahead of
the clock throws `ERR_FUTURE_COMPATIBILITY_DATE` and the test pool fails to
start.

The `workerd` build date does not come into it. I checked by running the
tests with `compatibility_date` set to `2026-12-04`, which is newer than the
pinned build (1.20261129.1): all 43 passed. Setting it to `2026-12-06`, one
day ahead of the clock, failed immediately with
`ERR_FUTURE_COMPATIBILITY_DATE`.

So the convention of using the day the step was created is safe. It is only a
future date that breaks, and it breaks loudly.

## Client testing

Screenshots committed in this folder, exact lowercase names:

- Claude: `step-03-resources-and-prompts/claude.png`
- ChatGPT: `step-03-resources-and-prompts/chatgpt.png`

Each one has to show a note attached as a resource **and** the prompt being
run. Crop out anything private.

Test cases to run in each client:

1. Attach a note from the resource picker, then ask "what does this note say?"
2. Run `summarize_notes` with no arguments.
3. Run `summarize_notes` with `account: "Karachi Foods"`.
4. Run `summarize_notes` with `kind: "call"` and check the follow-ups are listed.
5. Create a note, then re-open the resource picker and check the new note is there.

### Results

| # | Claude | ChatGPT |
| --- | --- | --- |
| 1 | | |
| 2 | | |
| 3 | | |
| 4 | | |
| 5 | | |

_(Fill these in after deploy. Note anything a client did not render at all.)_

If a client shows no resources or no prompt menu, that is a client gap, not a
server bug. Check the server with the MCP Inspector against the live `/mcp`
URL: `resources/list`, `resources/read`, `prompts/list`, `prompts/get` and
`completion/complete`. Record which client was missing which primitive — that
is the portability point from the skills section, observed rather than
asserted.
