# Instance agents, Sandbox, Browser and LLM — implementation proposal

Current execution decision: [Linux workspace execution](linux-workspaces.md).
This supersedes the dedicated Browser-contract portions of the earlier plan.


Status: **full target proposal; partial runtime implemented**.
See [native application integration](../../development/agent-platform-application.md)
for the exact mounted inventory and remaining production gates.
The complete capability inventory below remains the target. Design baseline: 2026-12-08. This dossier
consolidates the requested architecture; capability names, routes and packages
below are new proposals, not claims about the running product. No executable
contract release, implementation claim or production deployment is created by
these documents. Repository documentation is intentionally written in English.

## Decisions

- Four independently selectable system contracts: `ulvia/sandbox`,
  `ulvia/browser`, `ulvia/llm` and `ulvia/agents`. A contract need not have
  its own process. Approved installations and exact releases select Providers.
- Hosting owns cluster allocations and instance resource policies. Control's
  persisted hosting authority manages allocations; no `superadmin` CMS role.
- Sandbox ownership is `(site scope, source Provider installation)`. Contract
  identity is deliberately not an ownership dimension. Agents owns the extra
  user/conversation boundary. Resource IDs alone convey no authority.
- All new capabilities have `access: admin`; additional guards distinguish
  instance administrators, Control administrators and approved Provider callers.
  No new `provider`, `operator` or `superadmin` access enum is introduced.
- Sandbox persists disk and execution memory, suspends after 900 seconds idle
  by default, releases active compute and restores the same private environment.
  Network peers, credentials and external business state are not rolled back.
- Generated code and visited web content are untrusted. The reference production
  backend uses microVM isolation, conditional on validated host prerequisites.
- Gateway is the authority boundary for capability calls; recipient Providers
  enforce ownership and domain rules; worker infrastructure enforces containment.
- Sandbox is generic: it does not automatically inherit its owner's CMS rights.
  Agents supplies a restricted, freshly authorized capability bridge per run.
- Browser has both bounded document capture and interactive sessions. Content
  and Authoring use the same Browser contract as Agents, through Gateway.
- LLM exposes model metadata and inference. Model tool calls are proposals;
  LLM never executes CMS, Sandbox or Browser tools on its own.

## Reading order and complete inventory

| Document | Scope | New capabilities |
| --- | --- | ---: |
| [Authority, allocations and shared protocol](policy.md) | Hosting additions, trust, budgets, errors, request conventions | 6 |
| [Sandbox](sandbox.md) | Environment lifecycle, execution and filesystem | 20 |
| [Persistent workstation](workstation/README.md) | Implemented candidate: fixed image, CLI, private disk, hibernation and worker provisioning | — |
| [Browser](browser.md) | Captures, sessions, files and jobs | 20 |
| [LLM](llm.md) | Allowed models, requests, events and media | 12 |
| [Agents](agents.md) | Configuration, conversations, runs and artifacts | 23 |
| [Delivery plan](delivery.md) | Packages, ordered milestones, tests, release gates | — |
| **Total** | **Four new contracts plus six Hosting capabilities** | **81** |

Every capability entry defines input, output, authorization, behavior and special
refusals. Common protocol rules and errors in policy.md apply to all entries;
local type definitions fix the bounds and referenced DTOs. Defaults are explicitly
proposed initial values, not measured safe production capacities.

## End-to-end flows

```mermaid
flowchart TD
  Control[Current Control administrator] --> Hosting[Hosting allocations]
  Hosting --> Quotas[Shared resource admission and accounting]
  User[Current instance administrator] --> Agent[Agents Provider]
  Agent --> Gateway[Gateway]
  Content[Content / Authoring Provider] --> Gateway
  Other[Other approved Provider] --> Gateway
  Gateway --> Sandbox[Sandbox Provider]
  Gateway --> Browser[Browser Provider]
  Gateway --> LLM[LLM Provider]
  Gateway --> Business[Selected business Providers]
  Browser --> Gateway
  Sandbox --> Quotas
  Browser --> Quotas
  LLM --> Quotas
  Agent --> Quotas
```

Browser-to-Sandbox requirements are declared and admitted like other Provider
requirements. A Browser-owned environment is not an Agent-owned environment.
Copies of explicitly selected files cross that boundary through binary contract
calls; no shared host directory, ambient token or direct database access does.

## Existing implementation evidence

- [Agent HTTP access](../agent-access.md) describes the current external SDK;
  [client README](../../../packages/platform/client/README.md) documents its
  discovery, binary transport and explicit idempotency behavior.
- [Gateway invocation types](../../../packages/platform/gateway/src/invocation/interfaces/Invocation.ts)
  already separate logical invocation from HTTP entry points.
- [Verified Provider context](../../../packages/platform/gateway/src/provider/server/transport/context.ts)
  carries the source installation when supplied by authenticated Provider calls.
  `providerId` and `connectionId` describe destination-side scope; they are not
  substitutes for `sourceInstallationId` when deriving an owner.
- [Provider access](../../../packages/platform/gateway/src/access/providers/ProviderAccess.ts)
  checks approved source requirements, destination selections and current grants.
- [Control authority](../../../packages/features/hosting/src/core/ControlAuthority.ts)
  checks the persisted Control instance and its current administrator.
- [Current capture composition](../../../packages/runtimes/ulvia-provider-server/src/runtime/content/captures/services.ts)
  injects a Unix CaptureEngine. Contract migration is proposed, not already done.
- [Current delegation bounds](../../../packages/platform/gateway/src/access/delegation/limits.ts)
  are short-lived and cannot serve as a retained conversation credential.
- [Benchmark worker](../../../infra/client-agent/runner/sandbox/worker.ts)
  is experimental infrastructure, not the proposed production security boundary.

## Explicit first-release boundaries

No cross-owner sandbox sharing, sandbox cloning, user-selected snapshot rollback,
arbitrary host mounts, raw browser-debug ports, unauthenticated inference, automatic
tool execution by LLM, or public cluster-management API. Instance agent use starts
administrator-only. There is no bundled collection or required published preview
Page. Existing business data is not backfilled, silently upgraded or replayed.

Deployment connection profiles and their secrets remain operator-configured in
the first release. Control chooses instance entitlements over those profiles;
tenant administrators cannot create endpoints or resolve deployment credentials.
Remote third-party Providers may consume Sandbox, Browser and LLM through ordinary
admitted calls. The reference long-running Agent bridge is host-owned; exposing
that continuation mechanism to remote Agents requires an admitted design, not a
private Edge protocol or a caller-supplied user identity.
