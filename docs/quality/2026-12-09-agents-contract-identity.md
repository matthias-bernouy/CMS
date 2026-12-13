# Agent contract identity — 2026-12-09

The user requested `ulvia/agents` instead of `ulvia/cms.agents`. The current
contract is `ulvia/agents@1.0.0`; the Provider manifest is `2.5.0`. Capabilities,
Gateway delegation selectors and administrator policy remain identical to the
previous `ulvia/cms.agents@1.1.1` implementation.

## Exact admissions and selection

The new contract digest is
`sha256:23bbfd44d9998d5380c810967dbf793b155fc61adde28d26f0b24aa435235dfe`.
The already admitted CMS identity remains exactly
`sha256:1c45e2622891d7c4db7376d812fa1ae2cfc09183d43129c5cc4ec292809cb12a`.
Its documentation has a separate retained source directory so later edits to the
current guide cannot silently change admitted historical bytes.

Fresh execution-enabled provisioning selects only the new Agent identity.
Execution-disabled provisioning and Control select neither identity. The normal
system upgrade retains enabled families, so an explicit additive transition adds
the new selection while preserving the old one. The native UI discovers the
selected catalogue, preferring the new identity; it never retries a business
command under a different identity. Both exact executors share the existing
owner-private store without rewriting conversation records.

The local operator review verified unchanged selections other than the addition,
unchanged existing manifest claims and identical Agent execution/delegation
policies. Applying its exact digest on `agent-visual` preserved all ten existing
conversation payloads and revisions. `agent-ready` retains its earlier approved
selection. No production deployment or distribution publication was performed.

## Verification evidence

The initial `check` passed all ten stages. Focused suites exercised immutable
admissions, bootstrap selection, the additive transition, root/delegated authority,
foreign-instance/Provider refusal, retained runtime mounting and publication
fixtures. The route owner lookup checks both installation account and Provider;
a foreign generic Agent selection cannot supply the retained local executor's
compute bridge or quota owner.

The shared owned-route lookup performs one catalogue resolution for the new local
identity, as the old single-identity implementation did. A retained-only selection
uses at most two resolutions, instead of one. Each UI identity resolution adds one
catalogue read for the new identity, or two for the retained identity; the resolved
value is cached for later calls. Concurrent unresolved calls can each resolve the
identity. Normal business commands are still invoked once. This is operation-count
evidence, not a latency measurement or production performance certification.

The first live run stopped at login 503 before creating a conversation or model
request. The official HTTP surface's exact namespace allowlist was missing the
new identity. That list now includes `ulvia/agents`, with a focused mounting test
that still rejects foreign and lookalike namespaces. Provider and Edge were
reloaded; no selection or business mutation was repeated to repair this refusal.

The subsequent live run succeeded in three decisions and two JavaScript
executions, using 41,711 input and 786 output tokens. It discovered/read the Page
list and confirmed the value 42 in a global variable and workspace file between
steps, then accurately described terminal file deletion. It performed no CMS
business command. Native browser checks confirmed the current conversation opens
through `ulvia/agents` and the retained `agent-ready` UI still works. The post-run
audit found no queued/running/uncertain execution jobs and zero active Sandbox,
Browser, LLM, vCPU, memory and model-media reservations.

Private evidence is under `artifacts/agent-lab/validation/agents-name-*.log` and
`artifacts/agent-system/visual/agents-identity-*.json`. It includes the operator
review/apply proof, browser checks and live conversation result. The first full
verification attempt found one stale SDK bootstrap assertion (25 contract families
instead of 26) after 5,062 general tests passed. It was stopped before the remaining
native stages completed. The corrected SDK suite passed all three tests and 95
assertions, including explicit presence of both exact identities.

The subsequent full verification exited zero. All ten static stages passed;
5,063 general tests passed with 177 conditional skips, followed by 90 passing
tests across the explicitly enabled native stages. These include real browser
capture, standalone Mongo, upgrade/rollback/crash recovery, accounts, Forms,
publication, two warmed Edges, backup/restore and fresh/restart TLS. The exact
local candidate was
`docker.io/cyaxis/ulvia-provider:0.1.0-verify-4818808b-9911-4ab4-a218-f9a4e9483d4b`.
Its BuildKit manifest-list digest was
`sha256:f91465473b0c4debd713308d0a318ba59181fc0a34e39011dca02789c85c20d0`.

The invocation was
`PATH="$PWD/artifacts/agent-lab/validation/tls-network:$PATH" bun run verify`;
its log is `artifacts/agent-lab/validation/verify-agents-name-complete.log`.
The test-only Docker wrapper selects an unused internal subnet for the exact TLS
fixture network because the host's default address pools are exhausted. It does
not alter assertions, certificate verification, other Docker commands or global
daemon configuration. This records a successful full invocation with that local
network helper, not an unmodified-host result. Earlier visual-journey counts are
historical and do not stand in for this verification.

The operator diagnostic is kept as one cohesive review/apply procedure despite
exceeding the source-size guideline: its bounded reads, immutable policy comparison,
explicit application and independent post-write fingerprint are reviewed together.

## Sandbox scope

This change does not implement new Sandbox lifecycle operations. JavaScript still
runs in an owner-scoped microVM with no network interface; its controlled SDK
bridge retains credentials on the host. Variables and files persist between
steps of one run, and the environment is deleted at terminal cleanup. Encrypted
memory/disk snapshot restoration has a separate proof; automatic 15-minute idle
suspension and cross-run restore are not mounted.
