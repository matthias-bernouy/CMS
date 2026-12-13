# Agent execution recovery — 2026-12-13

This review covers the `codex/agent-recovery` source delta and a separate local
application fixture. It is not a production release or proof of arbitrary website
reproduction. Existing user fixtures were retained.

## Observed failure and correction

A JavaScript result became unavailable about 2.2 seconds after dispatch. The
following request encountered a failed workspace and `STALE_TARGET`. The host
then promoted this into a global `uncertain` run. The available evidence does not
establish why the original VM channel failed; a five-minute timeout or OOM is not
proven.

New host paths return unconfirmed effects as tool observations, retaining exact
receipts and advising resource inspection. They do not generate global uncertain
stops or infer that a missing reply means no modification occurred. Historical
records and truthful lower-level metering/operation uncertainty remain readable.
A lost in-flight execution stays eligible for automatic receipt reconciliation;
its retained proposal is never blindly dispatched again. Foreign ownership,
revoked authority and invalid receipts still refuse.

Before every new code execution, the host refreshes workspace metadata. A failed
workspace is recovered through the existing Sandbox capability with its exact
identity, revision and incarnation. This restores the retained disk, retires old
channels and explicitly reports lost JavaScript memory/processes. The proposal
that requested recovery is not submitted. The model must reload working notes
and inspect actual CMS resources before deciding its next action.

Cleanup failures are recorded independently. They do not replace a primary
failure or invalidate an already verified business result. Physical cleanup
failure still prevents unsafe overlap.

## End-to-end test and second correction

The recovery correction iterations use the exact user request:

> Go reproduire à l'identique le site https://aelf1er-lehavre.fr

The harness submits through the conversational UI. It retains a baseline
revision, one idempotency key and the accepted run ID. Rerunning the observer does
not submit another task. Pages and screenshots are reviewed independently of the
agent's final answer.

The first iteration recovered the original workspace in about 1.3 seconds and
continued. It later failed while importing images: concurrent binary handles
exceeded their bounds, followed by shared Provider rate limiting which also
prevented job polling and image cleanup. This was an actual failed acceptance
attempt, not a successful reproduction.

The private guest SDK now serializes file transfers in a queue of at most 32
pending operations. Ordinary metadata calls are not queued. The host still caps
binary handles, bytes and individual files. Trusted `GatewayDispatchRejected`
rate refusals, certified before destination dispatch, wait with bounded backoff.
Each retry checks fresh authority and issues fresh delegation while preserving
the command key and rebuilding the exact binary stream. Unknown outcomes,
lookalike error strings, declared errors and revoked access do not enter this
retry path. Cancellation interrupts waiting. No Gateway limit was removed.

The previous exact private SDK preamble is retained for receipt comparison after
an upgrade. Only complete byte-identical trusted prefixes are recognized; marker
lookalikes cannot change execution identity.

## Imported-module execution context

The long scenario exposed another failure, reproduced without CMS calls: Bun's
async context is absent at dynamically imported module top level. Both its log
and SDK frames omitted the execution identifier. The host previously treated
these frames like an old channel, closed the VM and lost the heap. This explains
the reproduced import-related interruptions; it does not retroactively prove the
cause of every historical failure.

The host now refuses a well-formed SDK request lacking execution context before
dispatch and returns actionable guidance. It discards unscoped logs. It retains
the same frame-byte budget, and foreign execution IDs, malformed requests and
unscoped completion frames still retire the channel. No current identity is
substituted for missing authority. Imported helpers should export a function
called from the main execution, with explicit SDK callbacks.

The native microVM journey verifies this refusal without a mutation or heap
loss, then successfully uses a scoped imported helper. It also repeats the forced
interruption/disk recovery proof with exactly one mutation. The existing pinned
guest image is sufficient; only the host worker implementation changes.

## Streamed RPC budget

Bulk images exposed a second unnecessary VM retirement: the driver counted all
serially consumed RPC frames toward the six-MiB retained-output ceiling. This is
not a memory accumulation bound for streamed transfers. The output ceiling now
counts retained logs; each frame is capped at 128 KiB and the channel retains its
six-MiB pending-buffer bound. Execution deadlines, file bounds, authority and
Gateway rate limits remain in force. A further cumulative 256-frame ceiling in the authenticated worker connection
also retired long transfers after their already-consumed callbacks. That ceiling
is removed; the two-MiB worker buffer/frame bounds, 64 queued callbacks, ordered
request IDs, authentication and operation deadline remain. A real microVM
exchanges 1,024 scoped RPC calls with over 92 million payload bytes, remains
active and then passes the import/refusal and one-mutation recovery checks.

Private transfer read/write/release chunks now perform one current authority
check and zero contract metadata reads. They only consume a previously admitted
handle bound to the exact contract, capability and input. They cannot invoke a
Provider. Begin, commit and download retain the full discovery, grant and fresh
dispatch checks. Revocation and foreign-handle tests still refuse. Before this
change a local chunk performed the bridge, call and catalogue authority checks
and rediscovered the contract. No authorization cache was introduced. Trusted pre-dispatch rate refusals of
authority reads also wait and recheck instead of becoming language errors. The
private handle TTL is five minutes so it can survive a rate window; the four
handle/eight-MiB bounds and explicit release remain unchanged.

## Live inference interruption

During the same second AELF request, the development model adapter reached its
600-second operation deadline at step 204. Its diagnostic confirms a timeout,
child exit and no usable output. The coordinator paused at 11:19:06 UTC and the
same run resumed at 11:19:07 UTC, then completed further code steps without a new
user request. The discarded response dispatched no CMS tool.

The first observer incorrectly treated every non-running state as terminal. Its
failed assertion and paused-state export are preserved. The corrected observer
keeps observing `paused` with `usageUncertain` and the submission guard also
refuses starting another run during that reconciliation. Observation resumed
using the original accepted run identity; the test prompt was not resent.

Recovery charges the full admitted token ceiling for the stopped inference.
Those tokens are a conservative accounting amount, not measured model usage.
The diagnostic preserves that distinction; they must not be used as exact model
training or cost measurements.

## Observed orchestration cost and correction

The completed 294-step reproduction took approximately 164 minutes. Its exact
root trace contains 122,481 Gateway spans, of which 107,227 inspect the Access
actor. The same trace includes 3,254 `pages.get` calls for 238 Pages and 2,486 LLM
job polls. Nested spans are counted separately, and overlapping durations cannot
be summed into wall-time shares. The profile was computed offline from metadata;
no prompt or credential was copied. This is measured orchestration overhead,
not evidence that authority checks can simply be removed.

Ordinary bridge calls previously checked task authority at entry, call preparation,
catalogue preparation and again before dispatch. A host-created context now reuses
the entry check only for preparing that same call's catalogue. It is not a cache
of permission results: contexts are private, weakly held, created after a fresh
check and never accepted from guest arguments. Every dispatch and every trusted
backpressure retry still obtains fresh authority and delegation. Public discovery
retains its own check; local file chunks retain their single current check.

The focused before/after fixture measures four ordinary queries at 16 versus
8 host authority checks. It also refuses changed authorization during bridge
preparation or after descriptor resolution, prevents any business dispatch in
those cases, and refuses discovery after revocation. Existing transfer/retry/Pi
coverage passes: 67 tests, two optional Mongo skips, 5,517 assertions. This is an
operation-count reduction, not a measured total-run speedup.

The prompt also asks for immediate exact readback after each write, reuse of
confirmed results when current inventory IDs/revisions still match, representative
rendering after shared style changes, and one closing inventory/link audit.
Repeated full-body audits of unchanged pages are discouraged. Task scope,
current authorization and truthful verification requirements are retained.

## Final acceptance evidence and limits

The full reproduction (iteration 2) succeeded after 294 steps in approximately
164 minutes, retaining its run through the live inference timeout. Subsequent
exact-prompt invocations on the existing site succeeded: iteration 3 in 12 steps,
iteration 4 in seven steps, and the final iteration 6 in 50 steps. Iteration 5
was explicitly targeted QA feedback about typography, not an exact-prompt
benchmark. No blank-site reproduction was timed against the final efficiency
correction. Repeated whole-task invocations also extended this delivery; the
final site is frozen and no further agent task was submitted.

Iteration 4 took approximately 212 seconds versus 618 seconds for iteration 3,
with 336 versus 1,161 SDK calls. These runs had different model decisions and
work already performed. They are not a controlled total-speed comparison.
Iteration 4 made no Page writes. The established performance result is the
focused host authority-check reduction from four to two per ordinary call.

Independent checks after iteration 6, completed around 13:02 UTC:

- Paginated inventory and readback cover all 238 Pages, with no read failures,
  empty content, duplicate paths or duplicate IDs. All Pages remain drafts.
  The homepage's checked local routes resolve without external redirects.
- Managed-Files pagination reads 1,449 generations in 15 requests, totaling
  192,547,138 bytes, with no duplicate generation keys or namespace changes.
  Namespace credentials were neither requested nor returned. All 1,449 unique
  image references resolve to inventoried managed generations; none is missing
  or an unmanaged image URL. This is metadata integrity, not a byte-for-byte
  download audit of every image.
- Desktop and mobile homepage captures load all 16 images, with no JavaScript
  errors or horizontal document overflow. Both final images were reviewed.
- Eleven functional checks pass: desktop submenu, news pagination with changed
  article links, homepage carousel, bulletin next page, class-year filter,
  class-filter reset, photo zoom and Escape, portrait-letter filter, portrait
  reset, mobile menu open/close, and statutes-reader next page. The mobile menu
  uses native `summary`/`details`; an earlier button-only test falsely failed.
- Targeted QA corrected the primary font stack, news grid and portrait sizing.
  Measured source/clone news cards are both 400 by 400 pixels. After typography
  correction the first card's vertical position differed by approximately
  0.4 pixels. The initial reference portrait failed to load; refreshed reference
  captures loaded all images and are retained alongside the originals.

These checks do not prove exact visual fidelity for all 238 interiors, every
interaction, source broken-route HTTP semantics, or backend parity. PDFs still
link to the original site. This is not a fully offline replica.

Validation evidence:

- Initial and final static checks pass all ten stages. The final focused
  transfer/retry/Pi/authorization selection passes 67 tests with two optional
  Mongo skips and 5,517 assertions. Earlier selections overlap and are not added
  to these counts.
- Separate real Mongo tests cover known-usage failed and historical uncertain
  predecessors, owner/instance isolation, encryption, stale CAS, pin changes and
  refusal to retire unconfirmed billing.
- The real microVM journey exchanges 1,024 RPC calls and over 92 million payload
  bytes, refuses unscoped imports without mutation or heap loss, then proves
  durable file recovery, a fresh heap/bridge, stale-channel refusal, one external
  mutation and no replay. It explicitly flushes the file before interruption;
  unflushed writes are not promised durable after abrupt VM death. The earlier
  failed unflushed test is preserved.
- Provider rate limiting remains shared per source. Backoff does not reserve a
  polling lane or guarantee fairness against unrelated callers.
- A historical verification campaign passed before later fixes. Another campaign
  failed during concurrent source edits and a Forms initialization: Registry
  creation succeeded, then the installed-selection audit failed. A transition
  race remains a hypothesis. Frozen-source unit and isolated Forms reruns passed;
  those earlier failures remain recorded.
- On the final frozen executable sources, the complete `verify` log records
  5,251 unit tests passing, 185 skips and zero failures, followed by passing
  functional stages including native upgrade/rollback/crash recovery, accounts,
  Forms, publication, two-Edge browser hosting, and TLS fresh/restart journeys.
  However, the enclosing command returned 143 after the final TLS tests. Its
  cause is not established, so this is not reported as an exit-zero full campaign.
  A separate confirmation of the final TLS stage passed both fresh/restart tests
  and completed cleanup with exit zero using the same candidate image.
  No sealed production distribution or production performance proof is claimed.

Relevant source-level evidence includes
[`agent-runtime/tests/recovery.test.ts`](../../packages/foundation/agent-runtime/tests/recovery.test.ts),
[`agents/tests/execution/recovery.test.ts`](../../packages/features/agents/tests/execution/recovery.test.ts),
[`sandbox/tests/firecracker/frames.test.ts`](../../packages/foundation/sandbox/tests/firecracker/frames.test.ts)
[`authorization.test.ts`](../../packages/runtimes/ulvia-provider-server/tests/composition/media/resilience/authorization.test.ts)
and the real
[`recovery.native.ts`](../../packages/runtimes/sandbox-worker/tests/native/recovery.native.ts)
journey. The task's private artifacts retain guarded UI submissions, exact run
identities, full conversation/event exports, resource readbacks, screenshots and
verification logs. Those artifacts may contain user content and are not public
trace logs.

The pre-existing Gateway composition and coordinator are larger than the normal
file-size target. This patch keeps their authority/cleanup flow together; the
new workspace recovery and backpressure responsibilities have separate modules.

## Visual acceptance follow-up

Subsequent user review rejected the visual result. The previous passing inventory
and interaction checks established functionality and resource integrity, not
acceptable fidelity across page families. The positive homepage review was an
insufficient basis for describing the whole reproduction as close to the source.

An independent browser review found concrete interior defects: article headings
used 38px instead of 40px, body paragraph margins were zero instead of 16px,
author/date metadata was stacked without the reference separator, and the
association office page flattened two-column member cards into a sequence with
portraits up to 640px high instead of 160px wide. These are material defects.
The authored heading levels also differed on member names.

A targeted conversational QA follow-up was submitted once, retaining the existing
workspace and drafts. It is guided correction evidence, not a fresh exact-prompt
benchmark. Its scope is shared styling and representative history, recent-news,
office and homepage checks; it does not request another full crawl or import.
The run survived the interruption of the supervising chat without resubmission.

An intermediate collection update restored paragraph spacing but introduced a
layout regression. It was rejected by the independent review. A subsequent
browser readback matches the history page's heading rectangle, first paragraph
rectangle and map rectangle to the reference in the same browser at 1280px;
the office layout was still wrong at that checkpoint. These intermediate
observations are retained and must not be reported as final acceptance.

Future visual evaluation needs representative page families and states, with
source and clone rendered in the same browser and actual viewport. Preserve
structure, heading semantics and image proportions alongside spacing checks.
Compare full rendered pages; a count of resources, a few matching rectangles or
a model's final answer cannot substitute for that review. The development Linux
browser's system fonts differed from the user's browser, so wrapping claims
must identify the environment and compare both pages there.

## Cancellation receipt settlement

The targeted visual follow-up exposed a separate reproducible continuation bug.
After a deliberate Stop, the run became `cancelled` but its in-flight model
receipt stayed unresolved. The UI disabled the next message. The paused/failed
inference recovery path excluded cancelled runs, while ordinary late usage
reconciliation could not retire this Pi request's interrupted receipt.

The correction admits cancelled model receipts to the existing owner-bound,
exact-receipt reconciliation path. It records confirmed or explicitly conservative
usage, closes the Pi invocation and clears the pending host checkpoint. The run
remains cancelled, retains its error and history, gains no lease, and is never
launched. A new authorized user invocation can reuse the retained conversation
and workspace. Live receipt settlement was observed after restart of only the
isolated test Provider, followed by acceptance of a distinct targeted QA task.
No database repair or old command replay was used.

Focused regression evidence: 53 tests pass with three optional Mongo skips and
5,292 assertions. Separate real Mongo tests pass all three predecessor cases
(uncertain, failed, cancelled), with owner/instance isolation, encryption, stale
CAS and unconfirmed-usage fences. The added feature test checks refusal under
revocation, exact usage settlement, retained cancellation/error, no lease or
launch, and idempotent subsequent recovery. The Pi test checks that untrusted
metering stays fenced, trusted retirement closes the journal, and no CMS code
executes. The complete final-source verification is recorded separately in
`verify-cancellation-final.log`.

## Guided structural correction

The first visual follow-up was deliberately stopped after 47 steps and roughly
28 minutes, including a ten-minute inference interruption and automatic same-run
recovery. Repeated CSS inspection had not repaired the office structure. It is
retained as a cancelled, incomplete attempt, not a passed acceptance case.

A distinct guided task explicitly allowed reassembling the office Page's markup
while preserving its editorial text, identifiers, path and Files references.
It succeeded after 43 steps in about 13 minutes 50 seconds, installed collection
1.14.0, and updated only the office draft to revision 2. A rejected native `u`
tag was corrected without a global run stop. No media import or Page publication
was performed. This demonstrates recovery and guided capability use; it does not
establish efficient autonomous execution from the original request.

Independent review at an actual 1280px browser viewport confirms four 160px-wide
portraits, matching source natural heights and desktop x/y positions, two-column
cards, semantic h3 member names at 28px, and no document overflow. A separate
390px clone check confirms a single column, 160px portraits, responsive heading
sizes and no overflow. The external source tab remained at 1280px during that
viewport override; it was not falsely counted as an independent same-viewport
mobile comparison. The agent's paired 390px captures are separate evidence.

My guided instruction prescribed two desktop columns based on the 1280px review.
The source uses three cards on the first row at 1440px. That instruction-induced
difference must be attributed to the operator's simplified requirement, rather
than solely to the agent. Article author/date layout also remained different.
The final exact-prompt invocation is retained independently as iteration 9.

The Pi recovery regression file is 199 lines after the cancellation case. Its
shared receipt fixture and related retirement tests remain together deliberately;
no directory-fanout exemption or rule suppression was introduced.

A request to remove two payload directories from the completed B6ee5J test fixture
was rejected by automatic approval review because earlier explicit cleanup consent
named different fixtures. Neither payload was deleted. A safer cleanup removed
unused Docker build cache older than 24 hours (2.01 GB reported), retaining 40 GB
of cache, plus two unreferenced images from the completed earlier campaign.
Current verification images, user instances, volumes and snapshots were retained.

## Final executable verification

The complete `bun run verify` campaign on the cancellation correction finished
with exit status 0. Its main unit phase reports 5,253 passed, 186 skipped and
zero failures. The subsequent Mongo, durable workflow, browser/capture,
publication refusal/correction, native upgrade/rollback/restart/crash recovery,
Accounts, Forms, multi-Edge hosting and fresh/restarted TLS journeys completed.
The retained log is `artifacts/agent-recovery/verify-cancellation-final.log`.
This final campaign supersedes the earlier interrupted enclosing verification
process as current executable validation; the older results remain historical.
No executable source was changed after this campaign began.

This is local verification, not publication of a sealed production distribution.
The current model remains the Codex development adapter labelled GPT-6.3 Astra;
an independently configured open-model production endpoint was not evaluated.

A three-read, fully paginated inventory during final visual QA confirms all 238
Page identities and paths are unchanged and none is published. This verifies
resource preservation, not visual fidelity of every Page. The first large import
was performed before the final runtime correction; no new blank-instance import
benchmark was run on that final source.

## Final exact-prompt attempt and operator correction

Iteration 9 submitted the original reproduction request exactly once, in the
retained conversation and workspace. It was deliberately cancelled after 87
execution steps, 29 minutes 28 seconds, 1,881 SDK calls, 2,145,979 input tokens
and 30,537 output tokens. It did not crash. Cancellation completed without
unresolved usage, retained the workspace, and enabled the next-message control.
The run is cancelled and its persisted operator feedback is `partial`; it is not
reported as a successful autonomous acceptance benchmark.

The attempt installed structural office and article-signature components and
updated the history draft to group its metadata. It repeatedly audited already
verified Pages and oscillated between font variants. External source captures
inside the sandbox and CMS captures from the host did not have identical system
font resolution. Matching image heights across those environments encouraged
incorrect Arial substitutions and negative letter spacing. The agent eventually
restored the source's primary system-font stack itself in collection 1.15.7,
but retained two spacing compensations. No claim is made that every repeated
comparison was caused by fonts; excessive reads and compaction also remain.

After cancellation, an operator correction changed only the heading and office
styles' negative letter spacing to `normal`, plus the immutable collection
version. No script, browser permission, Page or asset was changed by this
operator correction. Collection 1.15.8 was prepared with complete preflight and
no diagnostics, published to the confirmed same-instance local Repository,
then installed through a reviewed plan with zero issues and no added/removed
resources. Publication and installation each retain keyed durable receipts.
The installed digest is
`sha256:18709a5ce4fbf2bc69fd135f48f745760641921e5b585a112357f08590fb0cc4`.
This operator intervention is separate evidence from the agent's result.

The local preview proxy refused the roughly 88 KB preparation body before
execution because its request limit is 65,536 bytes. The preparation used the
same instance's existing Edge loopback listener with the original logical Host,
Origin and administrator session. Authentication, Gateway checks, network rules
and proxy configuration were not changed. The initially refused requests created
no preparation receipt and performed no publication or installation.

Independent final browser checks at actual 1280px width show:

- History source and clone: h1 width 768px, height 96px, font 40px/48px at weight
  500, normal letter spacing; both documents are 2,379px high. Author/date x/y
  coordinates also match. Visual screenshots were inspected, not just counters.
- Office: four 160px-wide natural-height portraits and matching source x/y card
  positions at that viewport, with semantic member headings at 28px. The clone
  remains 24px shorter overall (1,589px versus 1,613px), so this is not pixel-exact
  acceptance of the complete page.
- Homepage: all 16 images are loaded, the History menu expands/collapses with
  its links, and no document horizontal overflow is present.

The final attempted 390px override did not change the inspected tabs' actual
1280px viewport. It was reset and is not counted as a new mobile verification.
Earlier guided 390px clone checks and the agent's captures remain separate,
qualified evidence, not proof of final-source mobile parity. All 238 Page
identities/paths remain drafts. Previous complete media-reference checks retain
1,449 managed images; 20 documents remain hosted on the source site. No global
reimport or Page publication was performed in this final correction.

The executable checks are green, but autonomous fidelity and efficiency are
not accepted as production-ready. Representative page-family checks, source and
clone in the same rendering environment, reuse of verified reads, and reliable
termination after useful work remain explicit follow-up requirements. There is
no new hard global step/token/time limit, and no global uncertain-result stop
was reintroduced.
