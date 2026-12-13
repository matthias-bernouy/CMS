# Durable instance-agent execution — 2026-12-10

Scope: `codex/instance-agent-lab`, persistent instance-agent-lab worktree. This is
local development evidence, not a sealed production distribution or an open-model
benchmark. The configured inference backend remains the Codex development adapter.

## Implemented and mounted

The visual fixture explicitly selected Provider 2.8.0, Agents 2.0.0 and Sandbox
1.2.0 through the ordinary reviewed system transition. Other selected contracts,
Pages, collections and other instances were checked unchanged. The worker reload
preserved the original suspended workspace and saved generation 4.

New clients discover `runs.start`, `conversations.open/inspect` and `events.list`.
The old conversation/run capabilities retain their admitted bounded schemas.
SDK discovery returns capability `id`; the Studio verifies that field before
choosing durable commands and never retries a mutation through a different API.

Durable checkpoints have mandatory working memory and a retained next decision.
A renewable lease replaces the global task deadline. Global step, SDK-call and
token ceilings do not apply to durable runs. Per-tool deadlines, model input
bounds and explicit operator allocations remain. Earlier transcript excerpts,
working memory and recent evidence have separate bounds; escaped output is bounded
after serialization. Expired evidence never authorizes replay.

Shutdown quiesces agents while their authenticated Gateway transport, job ticker
and database remain available. It then drains the listener, closes instance
resources and finally closes the control database. Current rights and exact pins
are rechecked before a new coordinator resumes the same run. Missing or unknown
child receipts, revoked authority and cancellation prevent automatic dispatch.

Activity pages are encrypted and bound to instance/owner/conversation/run/page.
Known old child results become thin digest-bearing receipts. Their admitted
storage consolidates without refunding metered work or releasing unknown
reservations. Remaining confirmed raw evidence has a durable expiry queue.
The sequenced worker protocol retains a watermark and recent receipts; retired
sequences refuse without dispatch. Guest files and RAM are independent of this
host protocol transition.

## Evidence

- `test-durable-complete.log`: 115 tests passed, 3,527 assertions; the separately
  enabled Mongo test is skipped by this ordinary suite.
- `test-durable-journal.log`: real isolated Mongo/envelope-crypto test passed,
  including pagination, concurrent CAS, cross-owner/instance refusal, ciphertext
  substitution, expiry and bounded expiry batches; its owned database was dropped.
- Task-engine tests execute 400 operations beyond 800,000 tokens. Coordinator tests
  simulate more than twenty minutes of lease renewal and reject cancelled/revoked
  handoffs. Worker tests pass 4,100 sequenced executions without duplicate dispatch.
- `native-durable-handoff-final.log` and `durable-workspace-proof.json`: the real
  configured model resumed the same run after a Provider restart, performed 90 SDK
  catalogue reads, wrote a private counter once and independently reread it as 1.
  The UI reports 92 SDK attempts including initial discovery across coordinators.
  An operator-only worker test then verified file and JS-memory restoration and
  deleted only this synthetic workspace. This restoration probe is not evidence
  of Gateway quota admission; the ordinary agent path was tested separately.
- `native-durable-cms.log` and `durable-cms-proof.json`: the real agent edited only
  a synthetic draft description, then an independent administrator read verified
  it and an unchanged sentinel. Five steps, nine SDK attempts, 82,612 input and
  1,922 output tokens. Synthetic Pages and workspace were removed.
- `durable-ready-proof.json`: visual instance ready, no active runs or queued/running
  jobs, no synthetic Pages remaining, original workspace suspended at generation 4.
- Native UI inspection verified the displayed 92-call counter and loaded a page of
  30 retained events, including the actual `run.resumed` event.

Evidence paths above are under `artifacts/agent-lab/validation/` for logs and
`artifacts/agent-system/visual/` for private fixture proofs. They contain no model
endpoint credentials in public documentation.

The local operator allocation was explicitly adjusted for retained conversations,
activity and the reservation ledger. Existing reservations, including unknown
ones, were preserved. Neither the model nor instance-user APIs can raise it.

## Cost and boundaries reviewed

A history page performs three bounded journal reads: head, earliest-page metadata
and an ordered page batch. At limit 50 it loads at most five archived pages plus
one head, each with at most sixteen 8 KiB excerpts, and returns at most 50 events.
Appending normally reads and CAS-updates one head, then performs two bounded
retention queries; rollover adds one immutable page and optional bounded deletion.
The conversation preview adds its existing head/CAS persistence. SDK discovery
attempts now also emit an activity event, so their cost is visible rather than
reported as zero. These are storage-operation bounds, not a latency benchmark.

Housekeeping retires at most four task steps per pass. Unknown jobs are never
compacted. Consolidation preserves reserved totals and period usage atomically;
a retry cannot re-charge inference or repeat a CMS mutation. Minimal idempotency
receipts still consume explicit storage; this is not unlimited physical capacity.

Coordinator and journal files remain above the size guidance where their CAS and
shutdown transitions are clearer together; run/recovery responsibilities were
split into dedicated modules. No production publication or deployment occurred.

## Final validation record

`check-durable-final.log` records all ten static stages passing. The final broad
ordinary suite records 5,136 passes, 178 skips and two timeouts under concurrent
native-test load. Both unchanged tests then passed in isolation: the CLI bootstrap
in 40.1 seconds against its 45-second bound, and system-upgrade planning in 4.4
seconds against its five-second bound. Their thresholds were not raised.

The full `verify` iteration completed its native journeys, including crash/rollback,
restart, accounts, Forms, publication, Edge and real TLS/ACME. That invocation is
not a clean monolithic pass: its earlier ordinary suite used three obsolete
current-release snapshots, and its source-archive compatibility stage failed while
the checkout was still being edited. The snapshots were updated to the actual
Agents 2.0/Sandbox 1.2 admissions and passed the broad rerun; the compatibility
stage was rerun successfully on frozen sources. This report does not replace the
exact-version sealed upgrade proof required before distribution publication.

Additional final regressions verify that malformed recovery receipts cannot leave
an abandoned run indefinitely Working, and that retired Browser IDs refuse without
dispatch while supplying a bounded fresh-session recovery hint. Native Browser
sessions and attached images are intentionally renewed after a coordinator restart.

## Browser refusal and worker transport incident

The later local incident in conversation `f01bdb86-5cac-4878-9ba8-bd5ea0fbedf6`
was not a disabled Browser: external captures and Content `pages.capture` both
returned actual PNGs. Creating a third simultaneous Browser session exceeded the
two-session host ceiling. A generic `CORE_UNAVAILABLE` incorrectly fenced all
subsequent business calls as uncertain.

Host capacity now refuses Browser creation with `BUSY` before boot or quota
reservation. The Agent scopes failures of the audited Browser 1.1.0 observation
operations to visual verification. Unknown CMS writes, unaudited Browser versions
and unconfirmed physical cleanup retain their conservative reconciliation rules.
Successful explicit closes retire the Agent's session ownership. Instructions and
independent review require feasible continuation and an honest account of missing
visual checks; failed optional captures do not establish uncertain CMS writes.

The workspace RPC now serializes concurrent bridge calls within a bounded queue,
normalizes absent successful values to `null`, and forwards only explicitly public
`WorkspaceBridgeRefusal` diagnostics. Arbitrary host exceptions remain concealed.
Focused regressions cover capacity admission/release, Browser failures followed by
business work, mutation uncertainty, concurrent calls, undefined results and secret
non-disclosure. The local browser acceptance also checked visible progress and
statistics, mobile overflow and JavaScript errors.

A full verification attempt exhausted disk space in disposable upgrade fixtures.
Its reports were retained, its disposable checkpoint copies removed, and the
verification restarted. The interrupted workspace restore produced a truncated
scratch disk before any task execution. That file was quarantined; ordinary
workspace recovery restored the authenticated retained disk and restarted memory
and processes. No CMS mutation was replayed. The original uncertain run history
remains recorded rather than rewritten.

The local fixture's monthly input-token allocation subsequently refused admission
at 9,507,499 used tokens because the next conservative reservation required
512,000 tokens against a 10,000,000 ceiling. An explicit operator CAS raised only
that fixture's input-token allocation and policy to 1,000,000,000, retaining usage
counters. This is a local testing allocation, not an unlimited production policy.

Operator-approved disk cleanup removed 44 unreferenced images and 5,157 detached
anonymous volumes. Active services and named volumes were retained. Raw inventories,
removal receipts, native capture/UI evidence and validation logs are under the
private local `artifacts/` directories; these are dated measurements, not permanent
capacity guarantees.

The final ordinary suite passed 5,144 tests with zero failures. Focused Browser,
quota, authority, continuation and Unix bridge suites passed 24 tests. New evidence
is in `tests/composition/workspaces/browser.test.ts` and
`tests/composition/execution/computation.test.ts` under the Provider runtime, and
`packages/foundation/sandbox/tests/workspaces/bridge.test.ts`.
The final full command reached its last TLS stage after successful Docker
monitoring, crash/upgrade recovery, accounts, Forms, publication and Edge journeys.
It exited nonzero because Docker had exhausted its automatic address pools, before
TLS assertions ran. One labelled, detached test network was backed up and removed;
the exact same candidate Provider image then passed fresh and restart TLS/ACME
journeys in a standalone rerun. This is complete component evidence, not a claim
that the monolithic command exited zero, or a sealed production release proof.
