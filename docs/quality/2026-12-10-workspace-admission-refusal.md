# Workspace execution admission refusal — 2026-12-10

Scope: the local Agent Studio fixture in `codex/instance-agent-lab`. This is a
local correction and acceptance record, not a production release approval.

## Cause

The fixture retained 128 Sandbox execution receipts against an allocation of 128
executions and 128 MiB of execution-history capacity. Earlier development tests
had consumed most of that allocation. The worker was healthy; a further execution
was refused by quota admission before job insertion.

The runtime let `QuotaError` reach a generic feature error classifier, producing
`CORE_UNAVAILABLE` / HTTP 503. The Agent then treated the start failure as an
unknown execution outcome. The reported user's fourth execution never acquired a
job receipt and never dispatched its code.

## Correction

Execution accounting now selects the error vocabulary of the exact API:
Workspace execution history exhaustion is `QUOTA_EXCEEDED` / HTTP 429; retained
ephemeral contracts preserve their declared `FORBIDDEN` vocabulary. Disabled
allocation, bounded contention and unexpected accounting errors remain distinct.

Only the proven Workspace start quota refusal becomes `TaskRequestNotStarted`.
The task stops as `blocked`, with no result poll or automatic retry and no false
unknown-effect flag. Actual unknown start/transport outcomes stay conservative.
No authoritative contract bytes or execution limits were silently changed.

The test instance received an explicit operator CAS update, allocation/policy
revision 3: 384 retained executions, 384 MiB of execution-history capacity and
512 MiB of retained model events. Other limits and all historical reservations
were preserved. This is a bounded test allocation, not unlimited history or
automatic receipt retirement.

The user's workspace was saved with the same identity and incarnation. Its
historical run was not rewritten: after independently proving the refused job
absent, the owner acknowledgement API recorded inspection and enabled a new
request. UI acknowledgement text distinguishes this inspected historical outcome
from a current execution failure. The original task was not replayed.

Only the assistant-created old persistence fixture and the new synthetic
regression workspace were deleted through ordinary Agent APIs. User workspace,
conversation, messages, execution history and existing uncertain receipts remain.
Future acceptance work must account for retained fixture usage rather than
present a nearly exhausted shared test allocation as ready for users.

## Evidence

Private records live under `artifacts/agent-system/visual/`; command logs live
under `artifacts/agent-lab/validation/`.

- `test-workspace-refusal-all.log`: 36 tests passed, including real service
  admission before queue insertion, typed quota/disabled/contention failures,
  compatibility vocabulary, no polling/replay, current rights and isolation.
- `check-workspace-refusal-after.log` and the initial stages of
  `verify-workspace-refusal.log`: all ten static stages passed.
- `workspace-refusal-native-before.log`: a real-model synthetic task hit the full
  allocation and finished `blocked`, with known model usage and no execution job.
  Provider diagnostics recorded `QUOTA_EXCEEDED` / 429.
- `workspace-refusal-native-after.log`: after the operator update, a separate
  synthetic request executed JavaScript and read the SDK contract index, then
  succeeded in two steps. Its workspace was cleaned up.
- `workspace-refusal-restored.log`: the user's workspace identity/incarnation and
  saved generation were checked; the historical false uncertainty was inspected
  through its ordinary API. Execution history used 129 of 384 slots. Active
  Sandbox, Browser and model reservations were zero, with no queued/running jobs.

The full `bun run verify` was restarted on frozen executable sources and was
still running when this record was written. It is not reported as a successful
whole-repository verification. The configured model remains `gpt-6-sol` through
the remote `codex-development` adapter.
