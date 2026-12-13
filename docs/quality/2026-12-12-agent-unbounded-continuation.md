# Long-lived Agent continuation — 2026-12-12

This review covers the local `codex/agent-evidence` candidate. It is not a production
release or proof that a particular website reproduction is complete. The protected
`agent-fresh` instance was neither restarted nor modified by this task.

## Implemented behavior

Resource ceilings now accept explicit `null` values. Zero still denies admission;
a numeric host ceiling cannot be waived by an instance policy. Allocation changes
preserve settled usage and outstanding reservations. The local operator update
validates both proposed policies against a copied ledger before revision-checked
writes; it does not expose host authority through a tenant capability. Concurrent
updates may conflict and require a fresh operator read.

The local lab removes cumulative token, request, transfer, conversation and archive
ceilings. CPU, RAM, disk/snapshot capacity, concurrent execution and per-request
execution deadlines remain technical bounds. Metered model requests retain their
normal reservation and settlement path. Metadata whose storage ceilings are all
explicitly disabled avoids a permanently growing reservation list, after validating
its full request and checking that its installation remains enabled.

Conversation evidence has no default byte or entry lifetime ceiling. Each capture
rechecks explicit unbounded archive authority. The 8 MiB item bound, 32 pending
writes and 50-item read pages remain. Historical capture failures remain visible;
raising capacity does not reconstruct missing data.

Before rolling the active conversation preview, immutable encrypted owner-bound
windows are committed to `agent_conversation_windows` without a TTL. An unavailable
archive refuses eviction. Activity retains all committed pages. Existing Mongo TTL
indexes require an explicit operator transition; a binary replacement alone cannot
undo them. The current UI remains a recent conversation window, not a complete
historical browsing interface.

Pi uses its SDK's compaction-aware context and retained model/thinking settings.
Old journal bodies remain diagnostic evidence. Large active sessions compact before
a new prompt; in-flight prompts are never rewritten. Confirmed stopped model
requests can recover without a cumulative three-error limit, with delayed retries
and eight recent exact receipts. Receipt identity includes both run and pending
request identity. Unconfirmed physical termination, revoked authority and explicit
cancellation do not enter that automatic retry path. CMS mutations are not replayed
by model inference reconciliation.

The worker's explicit `retentionMilliseconds: 0` preserves saved workspaces until
explicit deletion. Effective expiry is zero and the interface displays “kept until
deleted”. Idle suspension remains 15 minutes. Worker keys, identity, pinned image and
saved generations are retained; later restoration still requires intact storage,
compatible execution infrastructure and current authorization.

## Security and performance review

Nullable limits were reviewed across quota admission, policy administration,
settlement, runtime reservations and local provisioning. Tests exercise foreign
instances, malformed amounts, disabled installations, finite host policy enforcement
and zero-limit refusal. Usage remains numeric; `null` is never coerced to zero.

Encrypted conversation archives retain exact instance/owner/resource bindings.
Native tests reject foreign owner/scope reads and enforce immutable duplicate writes.
Workspace tests reject foreign owners and stale incarnations after restoration.
Failure to archive cannot erase the active conversation.

A metered reservation now adds one quota-usage read before normal admission. The
unbounded metadata path performs the usage read and current installation lookup but
omits reservation insertion. Each unbounded diagnostic admission checks its current
selected installation and quota usage. Archive reads stay paginated and projected;
Pi's retained active projection and capture-ID caches are bounded independently of
lifetime journal length. No unrelated performance measurement campaign was run.
History reserves 256 KiB for each new bounded activity page and 2 MiB for each
archived conversation window when finite ceilings are configured. The unlimited
path still omits those ledger tickets. Reservations use immutable scoped IDs, so
retries do not charge twice. Refusal tests verify no first head/window is inserted.
Physical storage growth is deliberately retained and must be monitored operationally.

Existing cohesive coordinator/store files and their state-machine tests remain above
the repository's preferred file size. The recovery test is 181 lines and the workspace
lifecycle test 184 lines; their related refusal and restoration assertions remain
together. No directory-fanout error was introduced. A dated source scope and task-only
patch are retained privately under `artifacts/agent-evidence/unlimited-tasks/`.

## Validation

- Initial and final `bun run check`: 10 passed, zero failed.
- Final focused suite: 120 passed, one optional native skip, 5,891 assertions.
- Explicit native Mongo suite: seven passed, 191 assertions; the optional coverage
  was exercised separately against the candidate's own test database.
- Foundation workspace lifecycle advances 400 days, restores the same saved
  generation and checks another 400 days without automatic deletion.
- Pi recovery exercises 1,000 confirmed stopped requests with conservative usage
  accounting, bounded receipt ancestry and identical SDK context.
- Conversation-window tests exercise 250 turns, archive-before-eviction and a
  refused archive write that leaves the active record unchanged.
- Desktop/mobile UI smoke: permanent retention visible, no page errors or mobile
  horizontal overflow.
- Full `bun run verify`: passed, exit code 0 on 2026-12-12. Its general stage
  recorded 5,218 passed, 184 optional skips and no failures. Explicit native stages
  passed: image publication, animation/capture Browser journeys, Mongo persistence,
  execution host, monitoring, upgrade crash recovery, accounts, Forms, publication
  availability, shared Edge restart and fresh/restarted TLS. The focused/native
  suites and static check were repeated after the final finite-storage admission
  correction; the candidate integration images were then built from that source.

## Local activation and actual continuation

The operator changed only `agent-evidence.localhost:19000`. The exact instance's
host allocation and policy were updated without resetting 9,501,292 measured input
tokens. Thirteen activity pages and six heads received explicit permanent retention;
only that instance's `expiresAt_1` activity TTL index was removed. Its worker was
restarted with the same keys/image/snapshots and retention zero.

Conversation `2cf526e3-06ff-4f86-b7d0-c231a40dadc3` received one idempotent resume
request, creating run `b10aaeed-f6b4-465c-a7e3-7a02d317130f`. A subsequent cooperative
Provider-only restart preserved that exact run and its 13-message count, emitted
`run.handoff` and produced no invented final assistant response. The final deployed
source fingerprint, after the final finite-storage admission correction, is
`sha256:ccd7d657ff08e008e4830227386b61a3c0393ab9df6e952ab7d41400838913ff`.

At the recorded live observation on 2026-12-11 23:44:42 UTC:

| Observation | Result |
| --- | --- |
| Instance measured input tokens | 10,718,520, beyond the former 10,000,000 ceiling |
| Conversation diagnostic archive | 177,260,217 bytes, beyond the former 128 MiB ceiling |
| Historical capture failures | 3,080, unchanged after activation |
| Retained activity pages | 29; no activity TTL index |
| Resumed run | 45 execution steps; `blocked`, no runtime error, no uncertain usage |

The run finished with a deliberate functional `blocked` result. It confirmed the
unpublished homepage draft at revision 12 and local `aelf/accueil@1.11.0` installation
receipts. It reported missing navigation destinations/submenus and unavailable
Browser click/HTML discovery, plus incomplete mobile/interactivity verification.
That limitation is not a quota failure and this task does not claim to resolve it.
The local instance and its workspace worker remain available for testing.
