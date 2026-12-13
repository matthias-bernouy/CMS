# Ordered implementation, migration and verification plan

Status: proposed. This plan implements the [81-capability inventory](README.md)
and its invariants; documentation is not executable admission or release proof.

The [persistent workstation milestones](workstation/README.md#delivery-order-and-acceptance)
specify the next image/durable-workspace increment over the current partial
application. They do not claim the full inventory or its production gates passed.

## Package and runtime responsibilities

| Location, new unless stated | Responsibility and allowed dependencies |
| --- | --- |
| `packages/foundation/agent-runtime` | Model/tool loop, context budgeting and cancellation through generic injected ports; no CMS identities, environment reads or feature imports. |
| `packages/foundation/sandbox` | Generic microVM lifecycle ports, filesystem/stream adapters and explicit backend subpaths; no CMS ownership or capability logic. |
| `packages/foundation/browser-automation` | Bounded generic browser engine and explicit Playwright adapter; no tenant stores or CMS identities. |
| `packages/features/resource-quotas` | Allocation value schemas, atomic admission/reservation/settlement/usage ports and explicit memory/Mongo adapters; no operator/tenant authentication policy. Hosting owns allocation mutation authority and injects its policy. |
| `packages/features/hosting` (existing) | Control allocation administration, local resource views/policy, provisioning records and quota projections. Six capabilities plus reviewed provisioning schema changes. |
| `packages/features/sandbox` | Sandbox SDK feature, owner-scoped environments/executions, snapshot metadata, quotas and recovery. Foundation owns actual isolation mechanisms. |
| `packages/features/browser` | Browser SDK feature, private sessions/files/jobs, capture policies and owner checks. Consume Sandbox through an injected contract client, never import its store. |
| `packages/features/llm` | Model catalogue/inference SDK feature, normalized deployment ports, media, reservations, billing reconciliation and explicit upstream adapters. |
| `packages/features/agents` | Agent SDK feature, private conversations, run checkpoints, tool orchestration and Gateway bridge ports. Inject contract clients, not foreign feature stores. |
| `packages/platform/gateway` (existing) | Preserve identity, approved requirements, release selection, validation, audit and generic invocation; add only genuinely generic continuation/fencing support if needed, never model/snapshot/quota semantics. |
| `packages/platform/client` (existing) | Reuse SDK-facing discovery/call conventions; a trusted-host facade is explicit and must not pretend Node profile credentials exist inside the guest. |
| `packages/surfaces/ulvia-provider` (existing) | Register complete SDK features/executors and map injected services, authorization and errors; select no persistence or environment configuration. |
| `packages/surfaces/cms-edge` (existing) | Native authenticated UI/application routes and bounded polling/downloads; no provider storage, model secrets or process control. |
| Provider/Edge runtimes (existing) | Select adapters, resolve operator secrets/profiles and compose per-instance views; keep independent listeners and process ownership. |
| Explicit isolated worker composition root, if required | Own microVM supervision, OS privileges and host resource enforcement. Provider/Edge request handlers and untrusted guests never get a Docker socket or hypervisor admin API. Cross-service business calls remain admitted capabilities. |

These are responsibilities, not a requirement for one daemon per package or
contract. Confirm exact package names/exports before scaffolding. Keep public
roots adapter-light, declare subpaths and package dependencies, use local aliases
and top-level import type. Read each affected package AGENTS.md. Do not extend
Workflows v1 into arbitrary JavaScript execution or add an aggregate Edge/Provider
runtime. Ordinary workload scheduling is host infrastructure injected into each
feature; feature records own job state and durable dispatch intent.

## Milestones and acceptance gates

| Step | Work | Concrete completion evidence |
| --- | --- | --- |
| 0. Baseline and specification | Isolated worktree when concurrent edits are possible, frozen dependencies, initial `bun run check`; review all proposed schemas/authority paths. | Starting report retained in this workspace; no unrelated dirty work overwritten; every proposed capability has a defined guard, body/result and refusal behavior. |
| 1. Contract definitions | Author four complete SDK features and six Hosting additions, mocks, schemas, docs and generated bindings. | SDK admission/compatibility passes; no duplicate handwritten contract JSON or partial advertised implementation. New contracts start 1.0.0 only after admission. |
| 2. Hosting and quotas | Implement explicit allocation persistence, Control/local authority, indexed projections, atomic multi-dimensional reservations and settlement. | Tenant cannot raise allocation; concurrent Providers cannot oversubscribe; missing/malformed persisted policy refuses; billing period and reduction modes tested. |
| 3. Continuation authority | Implement verified retained execution scope, fresh actor reauthorization, per-step tickets/closures and incarnation fencing using injected host authority. | Revoked user/installation/selection cannot execute after queue delay or wake; generated code cannot supply actor/site; short delegation is not extended by trusting expired tokens. Real CMS mutation is blocked until this gate passes. |
| 4. Sandbox backend feasibility | Validate KVM/hardware/host kernel, microVM image, process boundaries, seccomp/jailer, network enforcement, encryption and snapshot compatibility on actual deployment hosts. | Real isolated JS and file test, forbidden host/network access, hard quotas and termination, snapshot+disk restore. Unsupported hosts fail readiness; no unsafe fallback. |
| 5. Sandbox feature | Implement all 20 capabilities, idempotency, indexed owner stores, snapshots, idle supervision and retention cleanup. | 15-minute idle suspension with a controlled-clock test plus one real configured timing journey; persisted JS variable and file survive restore; two resumes yield one active incarnation. |
| 6. Browser feature | Implement all 20 capabilities and Browser-to-Sandbox requirements, document mode, interactive mode and private binary exchange. | Captured pixels visually checked, no external fetch in document mode, interactive navigation tested, stale refs/SSRF/overlarge downloads refused and cleanup verified. |
| 7. Existing capture migration | Route Content/Authoring engine ports through admitted Browser calls; keep source preparation, private artifacts and exact-pin checks with their domain owners. | Installed example, prepared example and Page capture match expected locale/theme/viewport; refused/failed capture leaves business state unchanged and cleans transient Browser resources. |
| 8. LLM feature | Implement all 12 capabilities, encrypted requests/media, conservative reservation and normalized events; first fake transport, then one real configured upstream. | Tool proposals never execute; unsupported inputs refuse; measured/unknown billing distinguished; cancellation and uncertain dispatch retain safe accounting. |
| 9. Agent core | Implement all 23 capabilities, private transcript/workspace mapping, bounded loop, discovery facade, task allowlists and quota integration. | A real run discovers a capability, executes JS, reads back an authorized edit and exports a report; another administrator cannot read its conversation. |
| 10. Recovery and lifecycle | Exercise restarts, suspension, revoked owners, command uncertainty, retention, tenant disable and deletion across features. | No completed mutation replay, lost quota reservation, premature cancellation success, resurrected credential or silent empty workspace fallback. |
| 11. Product integration | Native configuration/chat/progress/attachment/result UI, provisioning, manifests, per-instance readiness and operator diagnostics. | Actual browser journey from configured admin through report download, idle wake and cancellation; private files rendered safely. |
| 12. Model panel and measurements | Add the selected adapters against verified provider documentation; freeze identical missions, inputs, tools, quotas and evaluator. | Success/read-back, token/cost completeness, model wait, Gateway calls, startup/snapshot/restore times and failures reported per model. No assumed model name/license/price equivalence. |
| 13. Handoff and optional release | Format executable edits, inspect diff, run focused suites and `bun run verify`; update documentation to implemented facts only when true. | Same-workspace before/after evidence, remaining limits and changed-scope diagnostics. Publication separately requires reviewed committed sources, exact build and sealed native upgrade proof. |

## Existing capabilities changed, not counted as new

- Hosting `instances.create`: persist an explicit complete allocation/policy as
  part of the durable creation plan before any compute/inference admission.
  Operator bootstrap does the same for Control. If adding a mandatory input
  changes compatibility, issue a new major Hosting release; do not mutate 2.0.0.
  An operator-owned explicit allocation profile may be expanded at creation, but
  its complete captured value/revision must persist, not be inferred on reads.
- Content `examples.capture`, `pages.capture` and Authoring
  `capture-prepared-example`: change injected engine composition to Browser,
  preserve their existing API/refusal semantics where possible. If latency,
  execution behavior, errors or outputs must change, issue compatible/new
  coordinates after generated admission checks; do not relabel an async job as
  the old successful capture response. Existing synchronous captures need bounded
  Browser polling within the admitted call deadline or an explicit new API.
- Official inventory, manifests and support matrix: add exact ready features and
  reviewed requirements, including generic non-`cms.*` official namespaces.
  Do not simply relax namespace checks or advertise unusable implementations.
- Current fixed Provider/Gateway call/byte ceilings: review actual transfer and
  polling counts against them. Distinguish anti-abuse transport bounds from new
  resource allocations; no blanket relaxation or replacement by tenant input.

Existing ready instances evolve through explicit reviewed system transitions.
Missing new fields remain invalid; there is no read-time allocation backfill or
automatic catalogue/selection replacement when an image starts. Preserve admitted
historical release bytes, exact manifests, operation bindings and recovery pins.
New provisioning writes disabled model-dependent services until profiles and
entitlements are configured; system installation alone claims no usable backend.

## Test matrix and security evidence

| Area | Required cases and assertions |
| --- | --- |
| Authority | Missing/spoofed source, other Provider, second installation of same Provider, other site, disabled source, revoked user/admin, rotated credential, revoked target grant, stale release, foreign IDs/cursors/receipts. Refusal before business reads/writes. |
| Ownership | Every resource list/get/download/output/cancel/delete path; metadata/error indistinguishability for foreign objects; user-private Agents mapping; no cross-Provider Sandbox file access through Browser. |
| Quotas | Simultaneous reservations from different workers/services, partial failure, unknown upstream usage, rollover, decrease/drain/disable, active/suspended storage, failed cleanup, Browser/Sandbox double accounting and lease expiry while compute is still alive. |
| Isolation | Host files/socket/admin APIs unavailable; symlink/path races, archive bombs, output/process floods, metadata/internal/DNS-rebinding/redirect/subresource networking, headless browser exploit containment assumptions and actual host configuration checks. |
| Persistence | Encrypted authenticated snapshots and transcripts; failed/partial snapshot, corrupt/incompatible image, stale generation, duplicate restore, crash before/after durable commit, clock refresh, old bridge rejected, no external mutation replay. |
| Business effects | Keyed command uncertain response, natural/non-idempotent uncertainty, browser form send timeout, no invented receipts/success, explicit reset, cancelled model still billed. Read back actual CMS state independently of the model. |
| Resource release | Abandoned upload/download, cancellation, backpressure, terminal crash, open-file cleanup, ephemeral capture destruction and retention sweep operation counts/loaded volume. |
| UI | Correct instance/admin checks, private stream/download behavior, unsafe generated HTML handling, polling cursors/gaps, interruption/reload and actual visual report/capture inspection. |

Tests belong under the owning package and relevant integration/image journeys;
match existing test style. Add meaningful behavior tests and independent oracles,
not copies of implementation. Measure exact per-request/step operation counts,
Gateway/internal call counts and transferred/loaded bytes. Use targeted repeated
`bun run perf --scenario ...` only after defining valid scenario IDs; do not
launch an unrelated measurement campaign to validate the feature.

Repository verification requires Docker Compose, Chromium, TLS/local listeners
and the new selected backend prerequisites. Missing prerequisites are failures,
not skipped success. A dedicated microVM deployment test stage must prove its
requirements explicitly if they cannot run in the default developer environment.

## Release and operational completion

Document exact exports, route bindings, job lifecycle, initial limits, quota
accounting, secret rotation, snapshot compatibility, restore/cleanup procedures
and retention. Feature docs target capability consumers; operator/storage/image
details stay in repository-root documentation. Configure diagnostics without
prompt/file/cookie/secret payloads. Control gets accounting, not tenant content.

Before a distribution: `verify`, reviewed source commit, exact versioned build,
then `bun run validate-upgrade --version <version>` with that receipt/images.
Review predecessor and native upgrade/rollback/restart/recovery journeys under
the release policy. Rebuild invalidates proof. Do not publish/deploy from the
design dossier or reuse an earlier release's proof.

## Primary implementation references

- [Firecracker production host setup](https://github.com/firecracker-microvm/firecracker/blob/main/docs/prod-host-setup.md): host prerequisites, jailer, seccomp, privileges and patching.
- [Firecracker snapshot support](https://github.com/firecracker-microvm/firecracker/blob/main/docs/snapshotting/snapshot-support.md): state/memory and separate disk management, restore behavior and snapshot protection requirements.
- [Playwright Docker guidance](https://playwright.dev/docs/docker): Chromium sandbox, non-root execution and untrusted-site precautions; a test image alone is not the security design.
- [Node VM documentation](https://nodejs.org/api/vm.html): a JavaScript context is not a security boundary for untrusted code.

These references inform the proposed design; they do not prove that our eventual
deployment is escape-proof. Validate the selected versions and host configuration
during implementation. Keep the isolation backend replaceable without changing
ownership, Gateway authority or consumer contract semantics.
