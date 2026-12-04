# Before and after: one bad tool against four good ones

This is step 02's required before/after artifact. The "before" is
[`src/tools/do-note-stuff.ts`](src/tools/do-note-stuff.ts), a single tool that
can do everything the notes server does. The "after" is the four tools in
[`src/index.ts`](src/index.ts). Both run the same storage code in
[`src/notes.ts`](src/notes.ts), so **nothing in this comparison is about the
implementation**. Every difference is in the metadata the model reads.

That is the point worth internalising: the model never sees your code. It sees
a name, a description, a JSON Schema and a set of annotations, and from those
alone it decides what to call and with what arguments. Those four things *are*
your product's interface.

## The two designs, side by side

### Before

```ts
server.registerTool(
  "do_note_stuff",
  {
    inputSchema: z.object({
      action: z.string().optional(),
      data: z.string().optional(),
      id: z.string().optional(),
      extra: z.string().optional(),
    }),
  },
  handler,
);
```

No title. No description. No annotations. Four optional strings.

### After

```ts
server.registerTool(
  "create_note",
  {
    title: "Record an account note",
    description:
      "Records a new note about a contact with a customer account — a call, " +
      "meeting, email or visit. Use this when the rep reports something that " +
      "happened, for example \"log that I called Ali at Karachi Foods, he " +
      "wants a price list by Friday\". Creates a new note every time, so do " +
      "not call it twice for the same contact. …",
    inputSchema: z.object({
      account: z.string().trim().min(1).max(120).describe("The customer account …"),
      kind: z.enum(["call", "meeting", "email", "visit", "other"]).describe("…"),
      body: z.string().trim().min(1).max(2000).describe("What happened, in the rep's own words …"),
      followUpOn: z.string().trim().length(10).optional().describe("… as YYYY-MM-DD …"),
    }),
    outputSchema: createNoteOutput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  handler,
);
```

## What actually goes wrong with the bad one

| | `do_note_stuff` | the four tools |
| --- | --- | --- |
| **Deciding whether to call it** | The name is the only clue, and it names a noun and a vibe. Asked "what do we have on Karachi Foods?", the model has to guess that a tool called "do note stuff" can also *read* notes. | `list_notes`'s description names the question it answers, in the words a rep would use. There is nothing to guess. |
| **Choosing the action** | `action` is a free string. "delete", "remove", "del", "DELETE" and "deleteNote" are all equally plausible guesses, and exactly one works. The other four reach the `default:` branch and throw. | There is no action argument. Choosing the tool *is* choosing the action, and the tool list is the enum. |
| **Filling the arguments** | Which of `data`, `extra` and `id` holds the account name? Nothing says. The handler happens to read the account from `extra`, which no caller could know. | Every field is named for what it holds and carries a `.describe()` written for the model. |
| **Catching a bad call** | Nothing is required, so `do_note_stuff({})` passes validation and fails at run time. The model learns its call was wrong only *after* the server has run. | `create_note({})` is rejected by the schema with the missing fields named, before the handler runs. |
| **Recovering from an error** | `throw new Error("bad action")` reaches the model as a protocol failure with no instructions. Its next attempt is another guess at the same free-text field. | Errors come back as results that name the bad value *and* what a good one looks like: `"2026-02-31" is not a valid date. Use the YYYY-MM-DD form of a real calendar date…` |
| **Asking the user first** | No `destructiveHint`, so the host has no way to know this call can permanently delete data. **The confirmation prompt does not appear.** | `delete_note` is marked `destructiveHint: true`, and also requires `confirm: true`, so neither the host nor the model can delete a note by accident. |
| **Reading the result** | One `JSON.stringify` blob in a text field. The model re-parses prose; a widget gets nothing to bind to. | A one-line text summary for the person reading the chat, plus `structuredContent` matching a declared `outputSchema`. |
| **Limiting blast radius** | One tool that reads *and* deletes. A host that approves it at all approves deletion. | The read tools are `readOnlyHint: true` and can run freely; only `delete_note` needs approval. |

## Why the good version gets called correctly more often

Four mechanisms, in rough order of how much they matter:

1. **The choice is made from the tool list, not from a string.** Picking
   between four named tools is a decision the model is reliably good at.
   Picking the right spelling of a free-text `action` is a decision with no
   feedback until it fails. Every constraint you move out of the arguments and
   into the tool list is a class of error that stops existing.

2. **A tight schema turns a wrong call into a fixable one.** An enum tells the
   model all five valid kinds, so a rejected `kind: "pigeon"` comes back with
   the answer attached. A `.max(2000)` rejects an over-long body at the edge
   instead of storing something the next step chokes on. Required fields make
   the empty call impossible rather than merely useless.

3. **Descriptions answer "when", not "what".** The name already says what the
   tool does. The description's job is the boundary: *use this when the rep
   reports something that happened*, *never to tidy up a note*, *call
   `list_notes` first if you do not have an id*. Those sentences are what stop
   a plausible-but-wrong call, and they are also where you put the things the
   schema cannot say — that `create_note` is not idempotent, that ids must not
   be invented.

4. **Annotations move safety out of the prompt and into the host.** A sentence
   asking the model to be careful is a request. `destructiveHint: true` is a
   fact the host acts on, and it holds even when the model is confused, the
   conversation is long, or a note body contains text trying to talk the model
   into deleting something. (See `delete_note`'s `confirm: true` for the
   belt-and-braces version, and step 16 for the full treatment.)

## How Claude and ChatGPT use the annotations

Annotations are hints to the **host**, not instructions to the model, and the
host is what decides whether a call needs your approval:

- `readOnlyHint: true` (`list_notes`, `get_note`) — the call cannot change
  anything, so a host can run it without interrupting you, and can allow it in
  a read-only or "ask before acting" mode. In Claude these are the calls that
  go through without a prompt; in ChatGPT they are the ones that do not need
  per-call approval.
- `destructiveHint: true` (`delete_note`) — the call can destroy data that
  cannot be recovered. Hosts single this out for explicit, per-call approval
  and keep it out of any "always allow" set. This is the annotation that puts
  the user between the model and the data.
- `readOnlyHint: false, destructiveHint: false` (`create_note`) — a write that
  only ever adds. Worth showing the user, but not the same risk as a delete.
- `idempotentHint: false` (`create_note`, `delete_note`) — calling it again is
  not free. It stops a host or model from quietly retrying a call whose reply
  was lost and creating a second note.
- `openWorldHint: false` (all four) — the tool only touches this server's own
  store; it reaches nothing on the open internet.

A host is free to ignore all of this, and a *malicious* server could lie in
every one of these fields — which is why annotations inform the user's
decision rather than replace it. Set them honestly; they are the only language
you have for telling the host what a call costs.

## Try it yourself

The bad tool is off by default. Turn it on, redeploy, and ask the same
questions with both sets of tools available:

```bash
# in wrangler.jsonc, set "ENABLE_BAD_TOOL": "true"
npm run deploy
```

Then in Claude, with the server connected, try:

- "What do we have on Karachi Foods?"
- "Delete the note about the price list."

Watch which tool is chosen, how many attempts it takes, and — for the delete —
whether you are asked first. Record what happened in `NOTES.md`, then set
`ENABLE_BAD_TOOL` back to `"false"` and redeploy.
