# Agent Linux workspace

The current execution candidate uses `ulvia/agents@2.3.0`, Provider `3.2.0`,
`execution-profile/v4`, `ulvia/agents.operator@1.1.1`, `sandbox-worker/v2` and `ulvia-workstation-image/v2`.
It runs browser automation inside the conversation's persistent Firecracker
microVM. The `ulvia/browser` contract has no executable claim or mounted service.
Its historical admitted bytes and old diagnostic records remain readable.
The independent CMS Content and example capture workflows are retained.

## Execution and persistence

The workstation contains Bun, Node, Python, Chromium/Playwright, Git, build tools
and package managers. The guest user may use sudo and install task dependencies.
The immutable root block device stays read-only. A private overlay on the
workspace disk stores system changes, alongside `/workspace` files and user
packages. Memory and the disk are saved on suspend; restore reopens fresh host
network and SDK channels. No user authority or host credential is stored in the
guest. The worker's key ring encrypts retained snapshots outside the VM.

An operator chooses a pinned image and allocates stored/active workspaces.
Capacity, disk, process, memory and per-operation transport bounds still apply.
Agent task duration, SDK call count and public proxy byte/request totals have no
cumulative ceiling on the current durable release. This does not promise infinite
storage or unrestricted host resources. Idle workspaces save and stop after
15 minutes; their configured retention can be indefinite.

## Network boundary

The guest has loopback and no network interface. Public access uses a host-owned
proxy, reached through one VM's Unix/vsock endpoint. The worker composes
`@bernouy/network-egress`; policy lives outside the guest, including guest root.
The proxy accepts CONNECT to port 443, validates DNS answers and dials the
validated IPv4 literal. Non-public answers, private/LAN/metadata destinations,
IPv6, and the worker host's own interface addresses are refused. Direct TCP and
private host routes are unavailable. Redirects require a new checked connection.
There is no arbitrary CMS/LAN exception.

Each workspace has at most 32 concurrent tunnels, a 32-connections/second rate
with a burst of 64, and a 120-second idle timeout. These are resource protections,
not a lifetime task budget. Guest tools use the configured HTTP(S) proxy. Local
preview servers bind VM loopback. `launchBrowser` bypasses the proxy only for
VM-local loopback names. Network refusals remain refusals after package installs.

This policy does not classify all public Internet services as safe, prevent
voluntary uploads of workspace data, or identify every cluster service hosted on
an unrelated public IP. Public destinations remain untrusted. Deployments needing
stricter egress can disable it. Additional destination allowlists require an
explicit runtime policy extension.

## Browser and model artifacts

Import `launchBrowser` from `/opt/ulvia/browser.mjs` and use normal Playwright
operations, including hover, click, keyboard and screenshots. Close browsers and
preview servers in `finally` blocks. CMS state changes use the SDK and current
Gateway authorization; guest root does not grant CMS administration authority.
Authorized CMS rendering uses the discovered Content capture API. Generic egress
cannot interact with a private CMS endpoint.

`ulvia.attachFile(path, {label, contentType})` transfers a regular workspace file
through the execution bridge. Files are bounded to 4 MiB. PNGs are checked for a
bounded header and at most 16,777,216 pixels, then uploaded through private LLM
media so subsequent model calls receive actual pixels. At most four recent
distinct PNGs remain attached. Other small files are retained as diagnostics.
Workspace captions have `sourceVerified: false`; they never become proof of an
external URL or task authority. Existing host-generated Content capture captions
retain their page/revision/viewport binding.

Transfers are local to one run, checked against their descriptor and digest,
and reauthorize on every bridge call. Revocation prevents completing an
in-progress upload. Diagnostics retain file bytes separately from trace logs;
`workspace.artifact` events retain their identifiers and provenance metadata.

## Execution recovery and transfers

Unavailable execution results become tool observations: inspect current CMS
resources and exact operation receipts, then continue authorized work. The host
does not turn these observations into a new global uncertain run or replay a
retained mutation. Historical run states and unknown model usage remain truthful.

A failed workspace is recovered through Sandbox with exact owner, workspace,
revision and incarnation checks. The retained disk is reused; JavaScript memory
and child processes are lost. The first call reports that recovery and submits
no task code. Reload working files and inspect resources before the next proposal.
Unflushed disk writes may be lost after abrupt VM death; ordinary suspension
flushes writes before saving memory and disk.

Guest file helpers serialize transfers with a bounded pending queue. Individual
files remain bounded to 4 MiB. A trusted Gateway refusal before dispatch can wait
for rate capacity; current authority is checked again and the command key/body
remain stable. Missing replies and error strings do not authorize a retry.
Cancellation stops waiting. These protections do not remove Provider rate limits.
See the [dated recovery review](../quality/2026-12-13-agent-execution-recovery.md)
for test evidence and acceptance limits.

Imported modules may lose Bun's async execution context at module top level.
An SDK call without that context is refused before dispatch while the VM stays
active. Export a helper function and call it from the main execution, passing SDK
callbacks explicitly. Foreign execution frames still retire the channel.

Streaming RPC bytes do not consume the retained-log budget, and consumed worker
frames do not count against a cumulative call ceiling. Individual frames
remain capped at 128 KiB, pending channel input at 6 MiB and retained logs at
6 MiB. Private transfer chunks recheck current authority without rediscovering
contract metadata; remote admission and completion still use the full Gateway.

## Local validation

Use an isolated persistent worktree and a separate fixture origin. Do not rewrite
an existing worker configuration or image receipt to make an old workspace look
compatible. Provision an explicit new worker/profile and fresh instance state;
existing live test instances must retain their current runtime and stored data.

Build the image with `infra/agent-platform/workstation/prepare.ts`, then run
`packages/runtimes/sandbox-worker/tests/native/browser.native.ts` with the exact
absolute receipt path. The native journey installs npm/pip/apt packages, exercises
actual Chromium interactions, checks private/direct-network refusals, saves,
restarts the worker, restores, and verifies memory/files/system/package state.
It cleans only its own test workspace. Unit coverage also checks DNS/host/rate
policy, sparse disk copies, image ownership, artifact isolation and revocation.
A development image result is not proof for a later sealed image.

The worker shares a five-minute lifecycle budget across RPC, automatic idle saves
and graceful shutdown. The local fixture relay allows longer idle responses while
the Gateway retains its per-capability deadlines. A manifest-only Provider update
refreshes reviewed selection authority even when selected contract pins are
unchanged; it never bypasses Gateway authorization.

## Release of workspace capacity

Deleting a workspace leaves an identity record so an old create request cannot
reuse that workspace. The pool first confirms worker cleanup and settles both
compute and persistent reservations. Reconciliation moves up to 32 completed
deletions per pass into encrypted records outside the active allocation. Workers
keep encrypted deleted records separately and look up a single identity on demand.
A failed settlement stays pending for reconciliation. Active and stored workspace
limits still apply. Archived identities still consume disk space.
