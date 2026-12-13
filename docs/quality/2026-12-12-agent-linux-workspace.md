# Persistent Linux agent workspace — 2026-12-12

This candidate moves browser automation into the agent's persistent Firecracker
workspace. It is implemented and exercised on an independent local CMS instance;
it is not a production release or a migration of the existing test instances.

## Implementation boundary

The executable `ulvia/browser` contract, feature package and runtime service are
removed. Historical admitted bytes remain archived, without an executable claim.
CMS Content and example captures keep their existing authorized capture worker.
Current identities are Provider `3.1.0`, Agents `2.2.0`, operator diagnostics
`1.1.0`, execution profile `v4`, worker `v2`, and workstation image `v2`.

The immutable guest base contains Bun, Node, Python, Chromium/Playwright and build
utilities. Guest sudo, npm, pip and apt can change its private persistent overlay.
Files, system packages and JavaScript memory survive a successful suspend/restore.
Guest root has no host Docker socket, KVM device, external NIC or host filesystem.
The host jailer and VM resource boundary remain authoritative.

A per-VM host proxy permits CONNECT to validated public IPv4 addresses on port
443. Resolution and literal dialing happen on the host. Private, metadata, mixed
DNS, IPv6 and the worker host's own interface addresses are denied. Loopback
previews stay inside the VM. The proxy has 32 concurrent tunnels, a 32/s connection
rate with burst 64, and 120-second idle connections, without cumulative request or
byte ceilings. SDK authority is checked independently on every bridge operation. Code and
installed dependencies share the same guest/task boundary; the Gateway authorizes
their calls with the retained task scope and current user rights. It does not
infer which package originated a guest request.

`ulvia.attachFile` transfers bounded workspace artifacts. Actual PNG pixels reach
LLM media; labels remain unverified source claims. Generic file bytes and captions
are retained in private diagnostic evidence, separate from trace logs. Transfers
are bound to one run and descriptor and reauthorize before model upload.

## Evidence

Raw evidence is retained under `artifacts/workspace-browser/` in this task checkout.
The final image receipt is under
`artifacts/agent-platform/workstation/image-59f037052b7103eb7777/receipt.json`.
Its rootfs digest is
`sha256:7d56c3b4e01b5247c947947b77daadc2ac21d4a8042bacc43368c19ad69107b5`.
The image recipe includes the guest worker, networking helper and ownership tool.
A development image result was followed by a separate sealed-image proof.

| Check | Observed result | Evidence |
| --- | --- | --- |
| Initial frozen install and repository check | 10 checks passed | `install.log`, `check-before.log` |
| Final source check | 10 checks passed | `check-handoff.log` |
| Final complete unit stage | 5,230 passed, 184 skipped, zero failed | `unit-final.log`, `final-validation.json` |
| Live resource audit | Machine contracts refuse ordinary administrators; zero active compute/media reservations; all 29 jobs succeeded | `resource-audit-final.log` |
| Live handoff readiness | UI, login, local Registry, publication connection and owned namespace passed | `handoff-readiness.json` |
| Native Linux workstation | npm, pip, apt, actual hover/click, public navigation and private/direct-network denials passed | `native-final.log` |
| Worker restart and VM restore | JS variable, file, system overlay and installed dependencies survived | `native-final.log` |
| Automatic idle save and restore | Passed with a 60-second test idle override; deployed policy stays 15 minutes | `native-idle-final.log` |
| Real Pi/Astra task | SDK discovery, zero Pages, Browser absent, npm install and actual screenshot vision succeeded | `agent-journey.log` |
| Current durable Studio flow | One `runs.start` submission, reload, desktop/mobile layout and no page JS errors | `ui-proof.json` |
| Studio save/restore | Save 92,450 ms, then restore and model task 148,534 ms; preexisting heap marker and package read without recreation/reinstall, real authorized CMS read | `ui-persistence-proof.json` |
| Final handoff workspace | Suspended, generation 3; active slot released | `handoff-workspace.json`, `handoff-status.log` |
| Diagnostic export | Captured coverage, 492 records, 2,092,105 bytes, zero reported gaps | `export-final.log`, `diagnostic-proof-final/` |
| Artifact authority and current catalogue regressions | 19 passed | `settled-regressions.log` |
| Worker transport and resource regressions | 27 passed | `budget-regressions.log` |
| Manifest authority regressions | 9 passed | `selection-regressions.log` |
| Final Pi and provisioning regression follow-ups | 34 passed, one Mongo case skipped; 10 provisioning cases passed | `pi-final.log`, `provisioning-final.log` |
| Upgrade fixture and deployment follow-up | 5 passed | `upgrade-fixture-final.log` |

The retained 73,319-byte reference PNG was reconstructed from diagnostic records
and inspected. Its SHA-256 is
`7c7cc8d006655d51c18082d76f80afcc79b31e13b109dc036eb1cb9c55414941`.
Subsequent retained LLM requests include the corresponding uploaded image ID.
This verifies actual vision input, rather than a path or a claimed screenshot.

## Whole-repository verification campaign

`bun run verify` was run twice. The second complete campaign built new local
candidate CMS images and ran all native stages. Monitoring passed (171 seconds),
real 1.0.25 system upgrade passed (217 seconds), Forms crash migration passed
(208 seconds), and retired MCP refusal/restoration passed (93 seconds).
Access passed (145 seconds), the native Forms browser/workflow journey passed
(138 seconds), and the publication availability journey passed. Shared Edge
hosting, publication, restart and two-Edge isolation passed (296 seconds).
Both real Pebble/Caddy TLS journeys passed (fresh and restart).

The complete command exited nonzero in two stages. Its default unit stage had
5,226 passes, 184 skips and four failures: two incomplete authority test fixtures,
an obsolete trusted-image-caption expectation, and a five-second deployment test
timeout. The fixtures and caption expectation were corrected; all four affected
cases passed in focused follow-ups. A final complete unit-stage rerun uses
`bun test ./quality ./tests ./packages --timeout 15000`, with the same Forms
integration flags disabled as the standard unit stage. The larger functional
per-test timeout accommodates this loaded host; it is not a performance budget.

The remaining native publication case failed during fixture Registry activation:
Gateway returned `outcome_unknown` while selection/dependency authority changed.
That attempt's logs remain intact. Its isolated rerun passed with the exact same
candidate image identities (89 seconds, 74 assertions). No refusal, authorization
check or test assertion was removed. The final complete unit rerun passed:
**5,230 passed, 184 skipped, zero failed**, across 1,439 files in 491 seconds.
See `publication-followup.log`, `unit-final.log` and `final-validation.json`.

Every native stage therefore has a passing execution, and the final full unit
stage passes. The earlier complete `verify` command still records its nonzero
exit; it was not rewritten or presented as a clean zero-exit campaign. Intermittent
Registry setup and Access revision failures remain investigation items: a passing
rerun does not establish their root cause. No production release was performed.

## Defects found during acceptance

The previous worker allowed only 60 seconds for automatic idle snapshots, although
its RPC path allowed five minutes. A large workspace needed longer and became
failed. RPC, idle reconciliation and graceful shutdown now share a five-minute
operation budget. Native automatic saving and restart/restore verify the fix.

The local fixture's TCP relay cut idle responses after 30 seconds. A real save or
recovery continued on the backend, while the caller received an uncertain result.
The relay now outlives Gateway operation deadlines. Recovery was inspected after
its lost response and was not replayed. A separately failed test workspace was
explicitly recovered from disk with memory loss acknowledged; that is distinct
from the successful heap-preserving snapshots subsequently tested.

After a manifest-only Provider update, provisioning treated identical contract
pins as sufficient and retained the old reviewed authority digest. Gateway refusal
was correct. Provisioning now refreshes authority through normal selection
validation. The existing test plan was refreshed through the ordinary selected
contract API, preserving exact pins and other Provider selections. The regression
checks the mutation count, lease loss and subsequent idempotent invocation.

Some old tests had incomplete authority fixtures or expected removed Browser
claims and trusted Browser captions. They were updated to current semantics.
The standard verification campaign and its focused follow-ups remain separately
recorded; a later passing test does not erase the original failure log.

## Operational scope and remaining limits

The new local fixture uses Pi with Astra through the Codex development adapter.
It has zero Pages and a local Registry/Authoring connection with a fresh seven-day
test PAT stored server-side. The token never enters the model prompt. Namespace
`workspace-lab` belongs only to this local Registry. No component was published
by this acceptance setup; the configuration is not proof of a complete site clone.

This test worker admits eight stored workspaces and one active workspace. A new
conversation needs a free active slot; save/stop the previous one when switching.
Current durable runs have no cumulative task/token/SDK-call ceiling. Individual
operation deadlines, physical disk/memory and admission capacity still apply.
The first CLI acceptance harness used the historical bounded API; the actual UI
and later harness use current `runs.start`.

A saved workspace occupies approximately 6 GiB with the current 4 GiB disk and
2 GiB memory image. Observed UI saves took 88–104 seconds. This is measured local
behavior, not a production latency budget or a compression optimization. Sparse
working-disk copies use bounded 2 MiB heap instead of writing every zero block.

PNG attachments are limited to 4 MiB and 16,777,216 pixels, with at most four recent
distinct images sent to the model. Other small artifacts are retained for analysis;
this is not large-video transport. Artifact metadata can appear through both the
explicit evidence capture and its activity event; analysis should use identity and
digest rather than treating every envelope as a separate user action.

Browser-enabled existing instances require an explicit migration. Normal system
review refuses silently dropping an enabled family. Old images and private state
were not silently converted. The existing user test instances were not restarted
or modified. The candidate is not evidence of uninterrupted multi-month execution.

Source review is scoped against the inherited prototype snapshot in
`baseline-source.tar.gz`; `task-only.patch` isolates this task from preexisting
uncommitted work. The workspace driver remains cohesive despite exceeding the
line-count guidance; lifecycle ownership and cleanup are reviewed together.

## Source review references

- [VM and network ownership](../../packages/foundation/sandbox/src/workspaces/driver/microvm.ts): cleanup is retained until stop confirmation; no borrowed VM is certified stopped by an empty supervisor.
- [Host egress proxy](../../packages/foundation/network-egress/src/core/proxy.ts): one resolution and literal dial per accepted CONNECT, with two authorization checks and bounded pending connections. No SDK catalogue scan is added to network requests.
- [Sparse disk copy](../../packages/foundation/sandbox/src/workspaces/driver/sparse.ts): exact size, exclusive owned target, cancellation, bounded buffers and no overwrite of a possibly newer interrupted disk.
- [Artifact bridge](../../packages/runtimes/ulvia-provider-server/src/runtime/instances/composition/execution/agent/media/artifacts.ts) and [authority tests](../../packages/runtimes/ulvia-provider-server/tests/composition/media/artifact-authority.test.ts): foreign run handles, forged owner fields and revoked user authority refuse before model upload.
- [Provisioning authority](../../packages/runtimes/ulvia-provider-server/src/runtime/instances/instanceProvisioning.ts): manifest identity participates in idempotent selection validation; other Provider selections are preserved.
- [Native workstation journey](../../packages/runtimes/sandbox-worker/tests/native/browser.native.ts) and [automatic idle journey](../../packages/runtimes/sandbox-worker/tests/native/idle.native.ts): real VM, packages, browser, snapshot, restart and restore.
