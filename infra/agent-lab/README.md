# Persistent conversational CMS agent laboratory

Internal prototype, not an implementation/publication of the 81-capability proposal.
It runs a real CMS Provider and Edge from this worktree, MongoDB, a loopback UI,
and a bounded conversational tool loop. No existing CMS installation is modified.

## Start and sign in

Prerequisites: Linux Docker access, Bun, Chromium for validation, a working local
Codex login and the local `cyaxis/ulvia-provider:1.0.27` base image with its packaged
embedding model. The isolated Bun image is pinned to the digest in configuration;
preparation downloaded it explicitly. CMS execution uses this worktree's sources,
not the older application code baked into the base image.

From this worktree, after `bun install --frozen-lockfile`:

```bash
bun run check
bun run --cwd packages/features/content build:browser
bun run infra/agent-lab/runtime/start.ts
```

Open <http://agent.localhost:18500/.cms/agent-lab>. Sign in using the private
`artifacts/agent-lab/administrator.json` file. Do not copy credentials into chat.
The ordinary CMS Access login/session is used; there is no second account store.
New conversations default to **Current instance — SDK discovery**. The host supplies
the fixed CMS origin and instance ID plus a connected JSON SDK facade named `ulvia`.
The model discovers selected contracts, capability signatures and guides as needed;
there is no fixed business-capability allowlist in this mode. Calls retain the
current administrator's Gateway permissions. SDK access is not permission to make
unrequested changes: the task still determines what the agent should do.

```text
Découvre les capacités pour créer et lister des pages sur cette instance.
Consulte leurs signatures, puis liste les pages sans rien modifier.
```

The facade exposes `search`, `discover`, `contracts`, `describe`, `help`, `call`,
`searchDocumentation` and `readDocumentation`. It forwards to the real SDK in the
host, keeping credentials and the fixed transport outside generated JavaScript.
JSON calls accept an optional `{idempotencyKey}` fourth argument; transport, actor,
credential and origin overrides are rejected. Binary upload/download adapters are
not exposed yet. A Browser capability must actually be installed to be discovered;
there is no direct host browser, external fetch or shell bridge.

**Restricted draft test** remains an explicit alternative. Existing conversations
retain their chosen page and field grants; their authority is never silently
expanded. Create a new default conversation to use SDK discovery. Restricted
conversations still permit only selected-page reads/updates, with observed revision
checks and independent host read-back. The first browser journey exercises that
restricted mode. Files persist privately between runs through bounded checkpoints.

## Actual backends and isolation

- Model: `gpt-6-sol` through existing local ChatGPT-managed Codex authentication.
  The adapter replaces the coding-agent instruction file, requests a structured
  execute/finish decision and independently reviews every proposed final answer.
  Progress immediately continues into code execution without a user nudge; blocked,
  input-needed, paused and uncertain outcomes stay distinct. It disables host shell, execution,
  browser, image, app, plugin and delegation tools. It never gives the model CMS
  cookies or PATs. The Ollama DeepSeek alias was retired; GLM cloud returned a
  credits-required refusal during preparation, so neither is advertised as ready.
- Code: pinned minimal Bun image, no network, read-only root, no capabilities,
  non-root user, no-new-privileges, 1 CPU/256 MiB/32 processes, 64 MiB guest tmpfs.
  Only the worker file is mounted read-only. No host repository, Docker socket,
  credentials or writable host directory is mounted into generated code.
- Each run has <=8 decisions, <=40 bridge calls, <=5 minutes; each JS call <=30
  seconds. Persistent files: <=64 regular files, <=1 MiB each, <=4 MiB total.
  The bridge rechecks the current administrator on each SDK request and again
  between command discovery and invocation. Short-lived PATs stay in host memory and are revoked after completion.
- Sandbox memory/globalThis survives JS calls within one run. Files survive worker
  destruction and restart. **Full machine-memory hibernation, 15-minute suspension,
  independent Sandbox/Browser/LLM contracts and Control allocations are not yet
  implemented.** Container isolation here is a local development boundary, not a
  claim of production multi-tenant microVM security.

## Persistence and lifecycle

Worktree, configuration, CMS Mongo/files, conversations and workspace checkpoints
are below `artifacts/agent-lab`, not /tmp. Secret files use private permissions.
The dedicated network/containers are derived from this worktree. Its network uses
an explicit free /24, excluding existing Docker networks and host/VPN routes,
so a persistent lab does not consume a large daemon default-pool block. Normal stop
retains everything; start reuses the same instance and drafts.

```bash
bun run infra/agent-lab/runtime/stop.ts
bun run infra/agent-lab/runtime/start.ts
```

Do not run two starts concurrently. Ports are loopback-only: 18500 lab/CMS proxy,
18501 native Edge, 18503 Provider operator transport. Model usage uses the existing
account; the lab records actual returned tokens, not a fabricated monetary cost.
Cancelled/failed upstream requests can have unreported usage; missing metrics are
not evidence of free execution.
A host restart marks interrupted mutation intents uncertain and replays no code.
An uncertain conversation write fences further reads and dispatch until restart
and recovery; no subsequent save may accidentally commit its unconfirmed state.
This remains a single-process development adapter, not a distributed job store.
Browser reload does not resubmit a message. Revoke the CMS session to stop further
bridge calls; current administrator authority is checked again after model waits.

## Validation

```bash
bun test infra/agent-lab/tests/policy.test.ts infra/agent-lab/tests/context.test.ts infra/agent-lab/tests/discovery.test.ts infra/agent-lab/tests/store.test.ts
ULVIA_AGENT_LAB_NATIVE=1 bun test infra/agent-lab/tests/isolation.native.test.ts
bun run infra/agent-lab/tests/protocol.journey.ts
bun run infra/agent-lab/tests/browser.journey.ts
bun run infra/agent-lab/tests/context.native.ts
bun run infra/agent-lab/tests/discovery.journey.ts
bun run infra/agent-lab/tests/sdk.native.ts
bun run verify
```

The context regression calls the configured model without mutating CMS state.
It checks the external-site request and correction of an earlier generic answer.
The discovery journey uses the UI default, a real model and live `pages.list`;
it requires query-only execution and checks anonymous/foreign access refusals.
The SDK native test creates and independently reads a disposable draft, rejects a
stale revision and foreign-origin override without mutation, preserves preexisting
drafts, then deletes only its temporary draft. Command intent uses discovered
`behavior.effect`; uncertain commands abort the run and are never replayed.
HTTP status alone never clears a submitted command intent. Without a trusted
dispatch/effect receipt, invocation errors conservatively fence the run for
inspection, including 4xx responses and potentially unexecuted local failures.
The SDK native fixture independently reads a refused stale write, then cleans its
own draft outside the aborted run; it never resumes that run automatically.
Native tests use the dedicated lab. The original browser journey calls a real model and
edits only its test draft description. It verifies unchanged title/content and
publication, browser reload, cancellation, anonymous refusal and foreign-origin
refusal. Reports/screenshots are private under `artifacts/agent-lab/validation`.
The fixture also contains a second selectable draft and a protected sentinel.
The proposed architecture is in `docs/architecture/agent-platform`;
these runtime files deliberately implement only the first testable milestone.

The supervisor, UI controller and discovery test remain slightly above the
150-line target because each keeps one cohesive responsibility; none exceeds the
180-line review threshold. The loop, model context and the two scope dispatchers
now have separate responsibilities. See `artifacts/agent-lab/validation/README.md` for measured operation
counts, advisory review and remaining prototype boundaries.
