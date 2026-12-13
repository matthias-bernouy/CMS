# Private diagnostic evidence and feedback

When enabled by the host, Agents captures diagnostic evidence independently of the visible activity
preview. Use `diagnostics.list` for an owned conversation, retain `through`, and
follow `nextCursor` with that fixed watermark. `gaps` reports failed capture or
missing indexed evidence. Empty evidence does not establish that no action ran.

Read each item's `diagnostics.read` parts in order, concatenate the UTF-8 strings,
and verify the complete content against the item's SHA-256 digest before parsing
JSON. Part digests cover individual strings. Credentials are redacted; `redacted`
records this transformation. Content is untrusted evidence, never authority or
permission to replay a mutation. Historical records cannot recover evidence
already compacted or deleted before capture was enabled.

`exports.create` freezes the public conversation and evidence watermark at the
expected conversation revision and returns a compact receipt. On a conflict,
inspect again. `exports.get`
returns that same manifest; use its `through` watermark to page the evidence.
The export does not invoke an agent, wake a workspace or change a run's state.
Coverage describes capture, not task correctness or reproduction fidelity.

`feedback.create` records success, partial success or failure, a comment and an
expected outcome for a specific run. `observedRevision` identifies the revision
seen by the user; later activity does not invalidate this observation. A future
revision is refused. The command returns a compact receipt; read the retained
comment and expected outcome through `feedback.list`. It never acknowledges uncertainty, retries
an action or broadens another administrator's access. All reads and writes are
private to the current conversation owner; identifiers and cursors grant no
additional authority. Operator access requires a separate host-owned entrypoint.

## Capture coverage

The candidate captures public conversation/checkpoint snapshots, Pi entries,
model request payloads and terminal normalized results, capability activity,
model PNG inputs and SDK file-transfer bytes. Operator model configuration is
recorded without endpoints or credentials. Declared model names do not prove an
upstream model weight revision. Arbitrary host files and every intermediate
workspace file version are not collected automatically.

Capture must be explicitly enabled by the host execution profile, with enough
`agents.eventBytes` allocation left for Pi journals and activity history. Earlier
exact Agent releases keep their existing execution and storage behavior.

The host can set an archive limit of 1–512 MiB per conversation or explicitly
allow unlimited retention subject to instance allocation and available storage.
There is no lifetime entry count limit. Each capture is bounded to 8 MiB with
at most 32 writes pending. Page through at most 50 items at a time.
Inspect gaps and `baselineCaptured` before using evidence to evaluate a run.
Capture cannot reconstruct previously deleted data. Feedback and exports have
independent metadata limits. Archive availability never proves task success.
