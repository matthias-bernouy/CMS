# Agent diagnostic candidate review — 2026-12-11

This report covers `codex/agent-evidence` in the persistent evidence worktree.
It is a local candidate, not a published production release. The source checkout
started from `e2bd829fe` plus the existing dirty Agent implementation. A task-only
patch and file hash inventory separate this change from that inherited work.
The protected checkout's tracked diff still matched the 1,569,708-byte starting
snapshot exactly at the source-preservation check. Its `agent-fresh` runtime was
not restarted, acknowledged, resumed or upgraded.

## Incident

The reported conversation stopped after approximately 16m38. Inspection found
an Authoring 2.0.1 publication admission refusal, not a run-duration ceiling.
No publication operation or Page had been created by that attempt. The runtime
classified the refusal as uncertain and fenced subsequent business actions.

The candidate accepts a verified delegated human administrator's source/root
pair while retaining current-rights checks, including queued execution. The
Agent recognizes only the audited pre-enqueue FORBIDDEN refusal as correctable.
Unknown dispatched outcomes remain fenced. Tests cover revoked authority,
malformed delegation and rejection before any operation is queued. No uncertain
operation from the protected conversation was replayed.

## Implemented boundaries

Agents 2.1 adds six owner-private capabilities: evidence listing/part reads,
feedback creation/listing and export creation/get. A separate five-query host
operator contract never enters tenant or Control plans. SystemJobs restores
causal trace context; Observability contracts and payload policies are unchanged.
Logs carry metadata and correlation IDs. Encrypted Agent state and independent
immutable evidence carry the actual conversation, model/tool and image data.

Capture is opt-in in the host profile and separately reserved against instance
storage quota. Older exact releases do not begin archiving simply because a
new runtime is installed. Commands return compact receipts; full manifests are
read through a query so they cannot exceed the generic keyed-receipt bound.

Owner and instance binding is checked before reads and rechecked before return.
The operator uses existing instance keys, refuses missing state and never wakes
a conversation. Export files are private, digest-verified and published by an
atomic staging rename. A failed export is not presented as a completed bundle.

## Native evidence

The independent fixture is `agent-evidence.localhost:19000`, with its own
Provider/Edge/Mongo, keys, data directories, capture socket and workspace worker.
It uses Pi 1.9.0 with the existing Codex development adapter (declared Astra),
not a newly configured open-model endpoint.

A real model-driven run created a draft Page, changed its description, reread
it, wrote a workspace file, opened example.com in an isolated Browser, captured
a PNG, supplied it to the model and closed the session. A second run used
`runs.start` on the same conversation, changed and reread that draft, reused the
workspace and captured another fresh Browser image. It completed in three
execution steps with 90,257 input and 1,050 output tokens. Its recorded limits
have `maxSteps=null` and `maxTokens=null`; this did not waive per-operation,
context, storage or administrator allocations.

After restarting only this fixture's Provider, a complete operator export
contained 279 records and 3,349,832 serialized bytes, three feedback records,
17 checkpoint snapshots, two valid PNG inputs and three trace roots. Every
part/item/file digest was checked. All evidence IDs and digests from the earlier
182-record export remained present. The final checkpoint was version 2,
completed, and the archive reported no sequence gaps.

Ten of twelve confirmed inference receipts had already been compacted; all
twelve complete terminal inference results remained in the archive. Temporary
LLM media had no remaining image bytes; two metadata tombstones remained.
The live Agent conversation/checkpoint remains separate from those receipts.

The feedback form and owner manifest download passed Chromium checks at
1440x1100 and 390x844, with no page errors or horizontal overflow. Operator
reads without the host token returned 401; a foreign owner reference returned
404. No credential appears in this report or in the task-only source patch.

Private evidence files are under `artifacts/agent-system/` in the candidate:
`archive-verification.json`, `compaction-verification.json`,
`export-final-after-restart/`, `durable-journey-result.json` and `ui/`.
Treat that directory, including its exports, as confidential.

## Focused checks and work bounds

The initial static check and the latest static check both passed 10/10.
`final-scope-tests.log` records 17 passing Agent durability, diagnostics, operator
transport and exact-release tests. The durability test covers both 2.0.1 and
2.1.0 with simulated elapsed time beyond 20 minutes and usage above the old
800,000-token ceiling. Revoked/cancelled recovery still executes no mutation.

`mongo-final.log` records two real Mongo tests, including reopening, encryption,
owner/instance refusal, fixed watermark pagination, Unicode chunk integrity,
credential redaction, quota refusal and interruption after blob persistence.
Storage is charged before blobs are written, preventing repeated interrupted
captures from creating unaccounted orphan payloads. Missing persisted head
fields fail without repairing that state.

A warm one-item evidence page uses four archive Mongo commands; a single part
uses two. A page loads at most 50 evidence headers, plus the limit+1 index probe.
These measurements exclude gateway authority, envelope-key initialization and
first-conversation quota reservation. Disabling capture adds no Page before-read;
enabling it adds one independent read for each known Content 2.0.0 Page mutation.
Job polling stores state changes, rather than copying the same payload each poll.
No real performance certification or benchmark budget claim is made here.

The full verification attempts and their final outcomes are recorded in the
candidate's `artifacts/agent-evidence/verify*.log`. Earlier attempts exposed stale
inventory assertions and catalogue-fixture timeouts. Assertions now reflect the
actual admitted releases. Immutable operator catalogue setup is warmed once per
test process; catalogue admission/file-integrity tests retain all assertions
with explicit setup hang bounds. Those are not runtime performance budgets.

The complete general suite in `verify-reviewed.log` passed **5,200 tests**, with
183 explicitly optional tests skipped and no general-suite failure. The later
native phases exposed three failures: an unhealthy historical Mongo before the
candidate was applied, a Workflow trigger revision conflict in the Forms
fixture, and an Edge port collision caused by overlapping verification runs.
The parallel run therefore exited unsuccessfully; it is not reported as a green
aggregate run. The second verification attempt passed all native phases but had
catalogue-fixture assertions/timeouts subsequently corrected and retested.

Every failed native scenario was then rerun individually, without overlapping
fixed ports: historical crash recovery passed 254 assertions; Forms passed 163;
shared hosting/browser restart with two Edges passed 2,616. Their logs are
`retest-native-isolated.log`, `retest-forms-isolated.log` and
`retest-edge-isolated.log`. The catalogue retest passed 14 tests; the system-plan
retest passed five. TLS passed both fresh and restarted-entrypoint journeys.
The final real Mongo evidence tests passed 54 assertions, including the final
trace-parent fix; final source type/style/architecture checks passed 10/10.

This is combined local acceptance evidence, with the aggregate-run limitations
above. No immutable production release, upgrade proof receipt or publication is
claimed. The task-only patch records the final reviewed local sources.

Three production files exceed the source-size review threshold: the cohesive declarative
operator feature, the atomic export CLI workflow and the archive store's write/
read lifecycle. They remain together to keep binding ownership, export cleanup
and capture accounting reviewable. The Mongo evidence test also verifies that an unrelated ambient request cannot
replace a retained Agent trace, while a genuine child span remains linked. The
test remains cohesive;
no directory-fanout error is accepted.

## Remaining limits

Evidence is best-effort, encrypted and redacted, not anonymized. A database
outage may prevent persisting even a gap marker; capture-failure logs must also
be considered. Coverage does not establish semantic success. The bounded archive
currently admits 32 MiB/16,384 entries per conversation; quotas and failed
captures can produce partial exports without stopping Agent business execution.
Arbitrary workspace file versions, removed pre-capture data, external site
versions and upstream model weights are not reproduced automatically.

This candidate has no archive retention/deletion UI or disabled-instance
forensic API. Operator reads require ready-instance credentials and keys.
Instance rollout, a production upgrade proof and validation against an actual
open-model endpoint remain separate operations. The protected user fixture has
not been silently transitioned to this candidate.
