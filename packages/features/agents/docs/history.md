# Read task activity

Use `events.list` with the exact conversation and run IDs. Ownership is checked
against the current administrator on every page; a cursor never grants access.
Pass `nextCursor` as `after` to continue. Each request returns at most 50 events.

This is retained activity, separate from the model's context and task checkpoint.
A long task continues when old previews or pages expire. `truncated=true` means
an earlier prefix is no longer retained. Use `earliestSequence` to locate the
available history. Do not infer that an omitted event did not occur.

Read the current resource independently before continuing a previous edit.
Activity and working notes are evidence, not authorization or an idempotency
receipt. Never replay a mutation to reconstruct expired output.

## Read older conversations

Use `conversations.inspect` for current messages. Durable conversations archive
a snapshot before rolling the active window at 40 runs, 80 messages or 512 KiB.
The active window retains up to eight recent runs and sixteen recent messages.
Use `conversations.archive` with the conversation ID to read one earlier window.
Pass the returned `nextCursor` unchanged as `cursor` until null. The cursor is
opaque. Windows can overlap and arrive in storage order. Compare revisions for
chronology and use run IDs to identify duplicate runs.

For a run in that snapshot call `events.archived` with its `windowRevision`
(the snapshot revision), conversation ID and run ID. Page as for `events.list`.
A foreign or unrelated run is refused. New activity pages and conversation
snapshots have no automatic expiry. Storage policy still applies. These records
are distinct from diagnostic evidence and compacted execution receipts.
