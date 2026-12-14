# Native instance agents — application integration

Historical evidence. The laboratory code and instance-specific scripts were retired on 2026-12-14. See [current tooling](../development/agent-platform.md) for executable commands.

> The [current agent Sources](../architecture/agent-platform/sources.md) replace the historical selection and upgrade instructions below.
> These are historical lab-stage notes. For the current Linux workspace,
> package installation and Browser-contract withdrawal, see
> [Agent Linux workspace](../development/agent-linux-workspace.md).


Status on 2026-12-10: executable development application, not published or certified
for production. This supersedes the earlier lab's missing-Browser limitation.
The [architecture dossier](../architecture/agent-platform/README.md) remains the
full target, including capabilities and lifecycles not yet mounted.

This dated snapshot predates the diagnostic candidate. See
[Agent diagnostics](../development/agent-diagnostics.md) for Agents 2.1, the isolated operator
contract, private evidence and export behavior. Existing fixture selections are
not evidence of an automatic transition to that candidate.

## Application boundary

`@bernouy/cms-edge` serves `/.cms/agents`, its static application and styles.
Authentication uses the installed Access contract and normal same-origin cookies.
The UI calls the installed Agents contract directly through the standard Gateway
HTTP routes. It has no privileged chat API, personal access token or separate
conversation/session database. HTML contains no conversation data and is served
with private/no-store caching and a restrictive Content Security Policy.

`@bernouy/ulvia-provider-server` composes the services. New ordinary instances
include execution contracts only when an operator supplies the absolute
`ULVIA_EXECUTION_PROFILE_FILE`. Control excludes these contracts. Existing exact
approved selections remain authoritative; a profile does not silently install
missing releases or repair persisted state.

Local application orchestration is under `infra/agent-platform/application`.
The loopback proxy preserves the logical CMS origin and forwards to CMS Edge;
it owns no UI or business operations. Provider, Edge and Mongo have separate
process ownership. The Provider uses its authenticated Gateway transport for
local capability calls, with the same logical origins, bindings and credentials.

## Mounted capability inventory

| Contract | Version | Executable capabilities |
| --- | --- | --- |
| `ulvia/agents` | `2.0.0` | `conversations.open/inspect/list`, `runs.start/cancel/acknowledge`, `events.list`, retained legacy conversation/run operations, `workspaces.get/suspend/delete/recover` |
| `ulvia/sandbox` | `1.2.0` | `environments.create/get/delete`, `executions.start/get`, `workspaces.create/get/list/suspend/resume/delete/recover`, `workspaces.executions.start/get/next-sequence/start-sequenced` |
| `ulvia/browser` | `1.1.0` | `sessions.create`, `sessions.get`, `sessions.navigate`, `sessions.observe`, `sessions.screenshot`, `sessions.close`, `captures.image` |
| `ulvia/llm` | `1.1.0` | `models.list`, `requests.create`, `requests.get`, `media.upload`, `media.delete` |

These are 42 capabilities, not the proposed full inventory. The candidate Provider
manifest is `2.8.0`; Agents inherits current user rights by default and retains persistent workspace operations.
Earlier exact artifacts, including Agents `1.0.0` and Sandbox `1.0.0`, are retained
with their original requirements and documents. The `agent-ready.localhost` fixture still uses its approved
Provider `2.3.0` selection. The separate `agent-visual.localhost` fixture uses
`2.8.0` after an explicit local transition of Agents and Sandbox. A running fixture
retains its selection until that normal upgrade workflow completes.

`ulvia/agents` is the current identity and the native UI discovers the selected
contract before invoking it. Fresh execution-enabled instances select this
identity only. The exact `ulvia/cms.agents` releases remain executable for
already admitted installations; a reviewed additive transition selects
`ulvia/agents` without removing the installed family. The visual fixture retains
its old selection alongside the new primary identity. No HTTP call is silently
rewritten from one contract identity to another, and conversation records are
not copied or backfilled. The renamed contract keeps the existing CMS
administrator policy; this naming change does not add other actor types.

Agents operations require the current owning local administrator. Sandbox,
Browser and LLM require a currently authorized calling Provider installation;
a local administrator cannot call their machine APIs directly. Their owner is
`(instanceId, siteId, sourceInstallationId)`, supplied by verified Gateway context.
Contracts in the same Provider installation deliberately share that owner.
Browser sessions exposed to generated agent code have an additional per-run fence.

## Task authority and persistence

The model receives the live SDK contract catalogue, discovery, descriptions and
published documentation. Credentials and delegation tickets remain on the host.
Every SDK call rechecks the persisted task lease, cancellation, user authorization
revision and exact Agent installation/selection pins. CMS business calls receive
fresh short-lived Gateway delegation. Provider requirements remain independently
checked for machine calls. There is no Internet-based bypass for local calls.

A run retains its verified caller and authorization scope encrypted with its record.
Agents 1.2 uses the current user's rights when `grants` is omitted. The native UI
sends no manual capability whitelist. The Gateway still rechecks actor rights,
Provider delegation policy, selected contracts, domain guards and instance quotas
on every call. Machine-only Sandbox and LLM capabilities grant no additional
human rights; the host manages them separately.

API clients may explicitly supply grants to narrow a task to capabilities, fields
and scalar resource constraints. An explicit empty array keeps restricted
read-only execution. Older exact Agents releases preserve their original grant
semantics; a stored run never gains rights through this UI or contract upgrade.
The model may only perform the user's requested task. Access to publication or
administration does not itself request those changes.

The native UI follows the Conversation mockup: private history on the left,
messages and expandable real tool activity in the centre, run statistics and
workspace controls on the right. Elapsed time uses retained run start/finish
events. Model identity, token usage and the run token ceiling come from actual
execution evidence. Cost is explicitly unmetered; older runs without timing or
model metadata show missing measurements rather than invented values. Sidebar
updates reuse the existing conversation polling response; only the local elapsed
clock ticks each second. Saved workspace bytes are storage evidence, not live RAM
or CPU telemetry. Activity summaries expose execution and results, not hidden
model reasoning.

Conversations are owner-private and use encrypted payloads, summaries and lease
projections. Lists load bounded summaries instead of transcripts. Jobs retain
verified ownership and context without bearer headers or live delegation tickets.
Durable CAS intent precedes model requests and tool execution. Unknown results
stop the run and never cause automatic replay. The owner can explicitly acknowledge
independently inspected uncertain effects before another task; this preserves
history and reservations and cannot clear unknown model usage. Completion receives a separate
model review against actual observations. Cancellation is persisted before
signalling the worker; physical cleanup finishes before another run is admitted.

An OS-held local host lock fences one supervisor incarnation. Startup removes
only orphan VMMs bearing that host's exact ownership label. Interrupted tasks are
paused or uncertain, and already verified terminal answers can be finalized
without executing again. Late completed inference jobs can reconcile token usage
without resuming decisions. Unknown external billing remains unknown.

Different cached compositions of one instance share physical execution ownership.
An operation is routed to the managed backend that created that machine, retaining
its composition and resource accounting until confirmed cleanup. A failed or
unknown stop keeps the reservation. Other instances and Provider owners cannot
acquire that route. This prevents a worker from claiming a shared queued job and
looking for its machine in a different composition's private map.

Context compaction preserves observation identities and the complete latest
result. Older evidence has explicit archive markers, original digests and bounded
excerpts; full execution results remain in encrypted jobs. The durable checkpoint
is saved before compaction, and authority is checked again before saving the
projection. Compaction never replays an action or reconciles unknown usage.

## Compute, network and quotas

JavaScript runs inside a jailed Firecracker microVM with its own writable
workspace, bounded guest CPU/memory and no network interface. Host cgroup PID and
file-size limits constrain the launcher; they are not guest process or per-file
quotas. The current workstation image additionally bounds guest tasks/descriptors.
With Agents `1.1.0` or `1.2.0` and explicit workspace allocation, files and JS globals survive
steps and later runs in the same private conversation. Workspaces are lazy and
retain their exact worker/image; healthy idle suspension preserves memory and disk.
Old contract selections keep their original ephemeral execution. See the
[workstation implementation](../architecture/agent-platform/workstation/README.md)
for local/remote provisioning, quotas, image tools and crash recovery. Browser uses
another microVM, Chromium's
sandbox and a public-only HTTPS CONNECT proxy. DNS answers are validated and
pinned; private/reserved destinations, non-HTTPS navigation, service workers and
downloads are refused. Browser does not receive the agent capability bridge.

Owned PNG captures can be read through the Gateway and attached to LLM requests
as actual image bytes. The bridge retains at most four recent distinct images,
bounds each PNG to 4 MiB, and deletes temporary media during cleanup. Media is
immutable, encrypted, charged to the instance ledger and scoped to the verified
Provider owner. Reusing an ID after deletion fails. The HTTPS inference adapter
requires explicit image support in its operator profile. The development adapter
uses private temporary image files and removes them when the request ends;
crash-time file sweeping remains a production gate.

Resource admission uses the persistent `@bernouy/resource-quotas` ledger and
host-wide capacity ceilings. An explicit local operator allocation is required;
`allocate-execution` initializes only fresh execution state. Explicit operator
CAS commands `update-execution-allocation` and `allocate-workspaces` manage existing
limits and private workspace pool admission. Existing allocations are preserved
until an explicit update. This CLI is not a mounted Hosting administration API. Instance
policy cannot enlarge the operator allocation. Trusted metering or confirmed
physical termination is required for settlement. Unknown resources keep their
reservation; expiration alone never makes capacity available again. Retained
record capacity transfers atomically when inference settles.

The local model profile uses the explicitly labelled `codex-development` adapter.
A separate HTTPS chat-completions adapter accepts operator-owned endpoints and
secret references; it has not been validated against GLM, DeepSeek or other
providers here. The development adapter has no monetary billing meter. Token
reservations and actual token accounting are not a production monetary guarantee.

## Evidence and remaining gates

`infra/agent-platform/studio/journey.ts` exercises the current UI with no grant
checkboxes: real model runs, public capability discovery, a private JS variable
and test file, Save and stop, reload/resume, Browser navigation and actual pixels,
expanded activity preservation, recorded token totals, and responsive layouts.
It reads no administration configuration or CMS content. Authorization tests in
`tests/composition/workspaces/authority.test.ts` cover inherited rights, explicit
restrictions, revoked or changed authority and cross-instance refusal. The SDK's
retained-implementation tests preserve previous delegation policy explicitly.


See the [dated visual journey review](../quality/2026-12-09-agent-visual-journey.md)
for the exact candidate, approved local installation, verification invocation and
remaining gates.

`browser.journey.ts` exercises native UI sign-in, a real model, live discovery,
a Page/description task, independent read-back, preservation of a sentinel Page,
reloading an active conversation, cancellation and anonymous access refusal.
`journey.ts` also exercised actual reference-site inspection through Browser.
`audit.ts` checks that ordinary administrators cannot enter machine APIs and
that completed journeys release active compute/inference reservations.
Unit tests cover owner/instance isolation, invalid inputs, stale epochs,
revocation, checkpoint races, interrupted effects and unknown usage. Private local
logs and screenshots remain under `artifacts/agent-lab/validation` and
`artifacts/agent-system`; earlier failed attempts remain historical evidence.

An earlier 2026-12-09 static check passed all 10 stages. The targeted lifecycle,
authority and run-key regression suite passed 23 tests; the separately gated
native OS-lock test had already passed. A real reference-site run succeeded in
eight steps, followed by an audit showing zero active compute/inference
reservations. Model-provided idempotency keys are scoped to the run, contract and
capability, preventing a new conversation from receiving an older Browser session.

The full general test rerun recorded 5,040 passes, 177 skips and three timeouts.
Those three files subsequently passed all 13 tests with unchanged timeouts.
The full `verify` command did not finish green: its final TLS stage exhausted
Docker's default address pools. A scoped retry with a dedicated non-conflicting
test subnet passed both fresh and restart TLS journeys on the exact candidate
image. This retry is separate evidence, not a clean full `verify` result or
release approval. Later lifecycle/run-key edits were checked in the native source
application and targeted tests; they are not covered by that older image.

Later native evidence includes a blind image-reading test and a real
Browser-to-Gateway-to-model reference-site inspection: nine steps, 156,337 input
tokens and 1,514 output tokens. Its subsequent audit found zero active compute,
inference or media reservations. This proves image transport and observation,
not reproduction fidelity. A subsequent private design run completed in 20 steps
(781,404 input and 9,239 output tokens), after one visual revision. Its exact
candidate is `courtside-lab/first-view@0.1.0`, preparation
`891ce1f9-fb4e-433d-9be2-6742c82fe0c2`, release digest
`sha256:1f64379c9d1b72dfd50c3a9297074ecd2fb60eadde8c478136758506e271e2cc`.
`visual.review.ts` independently verified the terminal run, all nine actual grants,
the candidate association, PNG digests and 1440/390 px dimensions. The original
journey's final read failed because its harness hand-encoded string parameters;
the independent read uses the exported HTTP codec and passed. That initial run
only prepared the collection privately. The post-run audit found zero active
compute, inference and image reservations, with no pending or uncertain jobs.

Independent visual inspection still found approximate logo/icons, typography,
navigation button styling and spacing. This is a private rendering proof, not a
claim of pixel parity. The final model answer also incorrectly described a
workspace source as retained after completion. At that stage the decision/review prompts
explicitly stated that run cleanup deleted `/workspace`; that prompt correction
was subsequently exercised by the three-step namespace verification run, which
reported the temporary file lifecycle correctly. Sources inside the private
Authoring preparation remain server-side; general cross-run workspace recovery was
not mounted at that historical stage. The newer `1.1.0` path documented above
uses persistent conversation workspaces and different factual lifecycle prompts. The latest guides include a Theme source extension compiled by a
focused test, addressing a missing format that caused earlier discovery loops.

The focused runtime, media, jobs and compaction suite passed 41 tests. Nine
bootstrap/release tests passed after checking the actual bootstrap inventory
(34 contracts, one Provider and three workflows). The current static check passed
all 10 stages. The subsequent complete `verify` invocation exited zero: 5,059
general tests passed (177 skipped), followed by 90 passing tests across the native
and explicitly enabled stages. This includes OS locking, browser capture,
standalone Mongo, actual upgrade/rollback/crash recovery, accounts, Forms,
publication, two Edges and fresh/restart TLS. The exact candidate image was
`docker.io/cyaxis/ulvia-provider:0.1.0-verify-946f00bd-983b-4676-b6ba-97f7540a7f45`.
The test-only TLS network wrapper selected unused internal CIDRs because this
host's default Docker pools are exhausted; it did not alter the assertions,
certification authority, listener checks or global Docker configuration.

After the native Provider restart, ordinary authenticated API reads found the
same private preparation, zero Pages and zero installed collections. Recapturing
both prepared examples produced the same PNG digests and bytes as before the
restart. This is CMS preparation persistence until its expiry, not a restored
agent workspace. Private evidence is in `site-preparation-after-restart.log`,
`site-captures-after-restart.log` and `verify-site-guided-final.log` under
`artifacts/agent-lab/validation`.

Following explicit user approval on 2026-12-09, the same candidate was published
to the Registry on `agent-visual.localhost:18800` and installed there through the
normal Authoring and Installations capabilities. The durable publication
operation succeeded before installation. Its retained source digest matches the
reviewed preparation, and an independent installation read confirmed three Blocs
and four examples. Desktop/mobile installed-example captures have the exact same
PNG bytes as the private previews. Pages remain empty; the active theme and site
settings are unchanged. `agent-ready` was not targeted. This approval grants no
future publication or Page mutation. Evidence is in `site-approved-apply.log`,
`site-installed-captures.log` and `site-approved-audit.log`; the private operation
journal is `artifacts/agent-system/visual/approved-application.json`.

Production still requires the automatic idle snapshot/restore coordinator,
durable snapshot key recovery, retention/purge and operator reconciliation flows,
a mounted Hosting allocation API, production model pricing/hard monetary bounds,
and deployment-host isolation certification. Media retention, interrupted upload
reconciliation and development-adapter temporary-file sweeping also need complete
operator lifecycle coverage. The current run deletes its sandbox
on completion; the separate encrypted memory/disk restoration proof is not an
integrated 15-minute hibernation service. Browser currently exposes observation
and capture metadata, not the complete planned interaction/media-download API.
Capture migration remains separate; the native application launches the existing
isolated capture worker for private prepared-example previews.

The performance plan explicitly declares the new targets. Without an admitted
native execution performance fixture, their scenarios return blocked with zero
measurements and earn no performance coverage. Static plan admission must never
be reported as measured performance or complete production readiness.


The 2026-12-09 identity transition preserved all ten pre-existing conversation
payloads and revisions. Browser verification confirmed the current conversation
opens through `ulvia/agents`, while `agent-ready` still resolves its retained
identity. A real model run performed two JavaScript executions, read a global
variable and file value of 42, listed Pages without mutations and completed in
three decisions (41,711 input / 786 output tokens). Its audit found zero active
compute, inference and image reservations. See
[the identity review](../quality/2026-12-09-agents-contract-identity.md) for the
current verification status, including a namespace mounting refusal corrected
before handoff.

The completed identity-change verification passed all ten static stages, 5,063
general tests (177 conditional skips) and 90 tests across explicitly enabled
native stages. The exact local candidate was
`docker.io/cyaxis/ulvia-provider:0.1.0-verify-4818808b-9911-4ab4-a218-f9a4e9483d4b`.
As in the earlier full run, a test-only TLS network helper selected unused internal
subnets on this host; assertions and global Docker configuration were unchanged.
The identity review records the invocation and evidence. These passing checks do
not remove the production lifecycle and deployment gates described above.

## Durable task execution

Agents 2.0 `runs.start` uses checkpoint v2, a 60-second renewable coordinator
lease, bounded 64,000-character evidence and an 8,000-character working record.
There is no global task deadline, step, token or SDK-call ceiling. The profile's
`maximumAgentSeconds` remains the retained legacy execution setting. Per-tool
deadlines and explicit cluster allocations continue to govern physical resources
and metered inference. No provider quota is widened by model-generated code.

The host yields only at a persisted safe boundary. On restart it revalidates the
original actor and exact installation pin, claims the lease by CAS and resumes the
same run. Pending operations need their exact owned terminal System Jobs receipt;
unknown or missing results stop continuation. An accepted draft mutation is never
replayed merely because the UI or model call was interrupted.

Activity pages are encrypted and bound to instance, owner, conversation, run and
page. Reads load at most five archived pages plus one head and return at most 50
excerpts. Eight archived pages per conversation and 30-day expiry bound retained
activity. Checkpoints retain recent evidence for 64 steps; known older child jobs
become thin immutable-digest receipts. Their storage reservations consolidate
without releasing unknown occupancy or refunding metered tokens. A durable
housekeeping queue compacts remaining confirmed raw results 30 days after a task
ends, at most four steps per 30-second pass. Minimal idempotency receipts remain.

The workspace worker's explicit sequenced protocol stores a mandatory watermark
and a bounded recent receipt window. Old sequences refuse without dispatch;
unknown receipts are retained. The guest image and its saved files/RAM are unchanged
by this host protocol update. Operators must load compatible worker code before
selecting Sandbox 1.2 and Agents 2.0.

## Pi inference recovery in the local trial

The Pi adapter retains its actual `pi-model:*` request ID separately from the
host task's model-step ID. Recovery resolves that exact owned System Jobs receipt,
records retirement in the encrypted SDK journal, and updates the task checkpoint
by CAS. A crash between those writes reuses the retirement receipt; it does not
charge twice or execute the discarded model proposal. Current actor and Provider
pin checks still precede continuation. One invalid older session refuses without
repairing its fields or starving other conversations on the recovery page.

A Codex development adapter failure is classified as `INFERENCE_STOPPED_*` only
after its local process has exited and its output streams have drained. The job
remains uncertain. Accounting releases local compute and charges its full reserved
512,000 input / 32,768 output token ceiling while retaining receipt storage.
Exact model consumption and monetary cost remain unknown. Generic unknown jobs,
remote model failures, cancellation, authentication failures and CMS mutation
uncertainty do not gain this automatic continuation. Transient local failures can
retire up to three inferences without a subsequent confirmed tool result.

A host reboot also terminates local workers, but old generic unknown jobs are not
silently reclassified. The trial's operator recovery records the exact pre-boot
job, physical-stop evidence and conservative charge explicitly. Workspace cold
recovery preserves the latest disk and discards lost memory; it does not undo or
repeat CMS commands. Local application startup reopens the configured Unix
workspace workers with their existing immutable image receipts before starting
the Provider. Remote nodes retain their independent process ownership.

Browser image preparation verifies already materialized pinned native binaries
against the verified archive before reuse. Identical read-only/root-owned files
remain untouched, including their inode and permissions. Mismatches fail rather
than overwriting binaries potentially retained by existing workspaces. New files
become visible only after complete materialization through an exclusive link.

Browser 1.3's explicit `maximumWidth` image query uses an isolated blank Chromium
context with all requests aborted for raster decoding. Source and pixel admission
remain separate from the 4 MiB capability response/agent transfer bound. Expected
size/decoder/format refusals preserve static corrective messages at the Provider
boundary; arbitrary guest errors are never copied into those messages.
