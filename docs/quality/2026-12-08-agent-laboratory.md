# Instance agent platform development

Historical evidence. The laboratory code and instance-specific scripts were retired on 2026-12-14. See [current tooling](../development/agent-platform.md) for executable commands.

> These are historical lab-stage notes. For the current Linux workspace,
> package installation and Browser-contract withdrawal, see
> [Agent Linux workspace](../development/agent-linux-workspace.md).


Current application status is recorded in [the native application integration](2026-12-10-agent-platform-application.md).
The sections below retain the dated foundation and earlier lab evidence.

Historical status on 2026-12-08: in development; not production-ready or published.
The [architecture dossier](../architecture/agent-platform/README.md) describes the
proposed full contract inventory. A definition or feasibility proof is not an
admitted runtime installation or a production readiness claim.

## Executable components

- [`@bernouy/agent-runtime`](../../packages/foundation/agent-runtime/README.md):
  generic task loop, nonterminal progress, independently reviewed final results,
  explicit blocked/input outcomes, cumulative budgets and durable checkpoint
  ports. CAS failure prevents dispatch; interrupted execution cannot replay.
- `@bernouy/sandbox/snapshots`: bounded streaming authenticated snapshot files.
  Ownership scope, environment, snapshot, generation, image and file kind are
  authenticated together. Plaintext is quarantined until the tag and digest
  verify; partial files and descriptors are released on refusal.
- [retired agent laboratory](../development/agent-platform.md): private local CMS/Edge and
  conversation UI exercising actual SDK discovery, current actor rechecks and
  isolated generated JavaScript. It uses local model-account authentication,
  fixed small budgets and a single-process development store.
- `@bernouy/resource-quotas`: shared per-instance multi-resource CAS accounting
  with operator allocations, narrower local policies, Provider-owned reservations,
  cumulative monthly usage and explicit settlement authority. It is not yet a
  mounted Hosting allocation flow or a host scheduler.
- `infra/agent-platform/host-proof`: reproducible pinned Bun guest, Firecracker
  1.18.0, KVM, memory/disk snapshot restoration and a replaced vsock control
  connection. The guest runs without host credentials, source or network.

## Local evidence and limits

The exact website regression exercises discovery and an independently reviewed
blocked result. A repeated trial exposed a reviewer missing host context and
truncated evidence; the adapter now shares host limits and preserves complete
observations or requests explicit compaction. Passing one model trial is not a
reliability claim. The latest model trial discovers the catalogue and produces
an independently checked blocked outcome while Browser is absent. It does not
finish with a promise to begin. The live test uses GPT-6-Sol; model variants and
failed attempts remain separate artifacts. No claim is made that every model
behaves identically or that the current transport is a production LLM service.

The native host proof restored a JavaScript variable and file after stopping the
VMM. Its memory, machine state and disk snapshot files are sealed before stopping,
then reopened from the authenticated set with independent expected ownership.
A foreign owner refuses before restore. The proof uses a transient in-memory test
KEK; it does not demonstrate production key recovery after a host restart. Private
plaintext staging is removed after stopping the old VMM and after restored
shutdown. The jailed variant also checks UID/GID 1000, zero effective capabilities,
no-new-privileges, active VMM seccomp and actual cgroup CPU/memory/PID limits.
It retains the upstream Docker seccomp profile plus a CAP_SYS_ADMIN-qualified
pivot_root allowance for jailer startup. The outer container AppArmor profile is
unconfined for this proof; no host-wide profile or daemon configuration is changed.
This is not a general approval of deployment hosts or arbitrary worker options.

Artifacts under `artifacts/agent-lab/validation` and
`artifacts/agent-platform/host-proof` are private local evidence, not release
receipts. Earlier full verification runs retain their actual failures; targeted
retries do not rewrite them as globally green. Run the normal workspace gates on
an immutable final source set before handoff and release validation separately.

## Historical production gates — 2026-12-08

The official Sandbox, Browser, LLM and Agents contracts are not mounted by this
work. The quota foundation still needs runtime enforcement. Persistent
ownership/job stores, durable continuation rights, encrypted snapshot lifecycle integration, browser egress, multimodal media,
instance provisioning and native product UI remain to implement. The lab's PAT
bridge and JSON conversation store are development adapters, not substitutes for
those boundaries. Active Browser traffic must stay behind an enforced network
policy for navigations, redirects, DNS and subresources.

Production readiness must fail if the selected isolation, keys, model backend,
allocation or admitted implementation is unavailable. No container fallback may
silently satisfy a microVM requirement. Existing capture migration stays separate
until visual, timing and cleanup parity is demonstrated.

## Earlier validation follow-up — 2026-12-09

The final targeted suite passed 69 tests; its one gated native isolation test was
run separately and passed. The real model journeys covered discovery, draft edits,
independent read-back, reload, cancellation and corrected bootstrap context. Both
bridges now retain uncertain intent after invocation errors regardless of HTTP
status. A later call cannot resume that run. Without a trusted dispatch receipt,
this policy may conservatively pause even an ultimately unexecuted invocation.
The UI labels additional model usage unknown after an interrupted request.

The full `verify` run passed its 5,009-test general suite and subsequent native
stages, then failed at TLS network creation because Docker's automatic address
pools were exhausted. That command remains a failure. The unchanged TLS fixture
subsequently passed fresh and restart phases on the same candidate image using a
private test adapter that adds a nonoverlapping internal /24. No unrelated networks
were deleted and no daemon setting changed. Final infrastructure hardening after
that full run received a fresh `check`, targeted tests and affected native journeys;
the earlier run is not presented as validation of later edits.

Private evidence and the exact remaining scope are recorded in
`artifacts/agent-lab/validation/resumed-review.json`. File-size advisories remain
for cohesive supervisor, sandbox adapter, model-discovery tests and VMM proof
files. The quota core's eight entries remain an informational grouping decision;
there are no blocking directory-fanout findings. These results do not mount the
planned contracts or establish production readiness.
