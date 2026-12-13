# Agent activity retention and SDK feedback

Date: 2026-12-10. Scope: the instance-agent-lab worktree and its local visual instance.

## Observed failure

The real homepage reproduction run created a draft at `/`, read it back and
captured it at desktop, mobile and intermediate widths. It subsequently stopped
advancing at step 15 while the UI continued to display `Working`.

The original event callback rejected a preview when the current conversation
plus the untruncated source text exceeded 512 Ki characters, or when the run
already had 255 events. Its rejected serialized update also prevented later
checkpoint/finalization updates from running. The last sandbox job had already
succeeded, no jobs remained active, but the persisted run lease/state survived.
The configured 800,000-token budget was only 56.9% consumed.

Separately, `ulvia.search({query: ...})` was rejected because `search` requires a
string query. The private worker intentionally sanitizes host exceptions to a
generic bridge refusal. The model misattributed that error to a preceding
successful capture, which caused repeated discovery.

## Changes

`appendActivity` bounds UI previews by their serialized UTF-8 size, after
truncating each large preview. A 416 KiB threshold leaves headroom for terminal
output within the previous approximate 512 KiB activity envelope. Detailed
previews stop at 253 events, reserving a limit marker, final event and potential
uncertainty acknowledgement within the 256-event schema bound. Saturation is
not an execution error. The marker retains the latest activity/progress without
growing the event array. Task checkpoints, outcomes and finalization continue.
This does not make storage or other quota failures recoverable automatically.

The UI expands the limit marker and labels the visible tool-call count as a
lower bound once previews are omitted. Existing history is not deleted or
rewritten. The marker does not claim that every omitted intermediate diagnostic
has another retained copy.

The Agent SDK records at most four safe, constant validation diagnostics in the
next decision/review context. Messages distinguish the string `search` signature
from the object `discover` signature. Arguments, credentials and arbitrary host
exception messages are not copied into that feedback. No extra Gateway call is
introduced; authorization, call budgets and uncertainty fencing remain intact.

## Evidence

- `packages/features/agents/tests/activity.test.ts`: oversized original results,
  escaped strings, byte/count saturation, current progress visibility, success
  and uncertain outcomes, one execution only, cleanup, terminal status, lease
  release and subsequent uncertainty acknowledgement.
- `packages/runtimes/ulvia-provider-server/tests/composition/workspaces/refusals.test.ts`:
  malformed search dispatches nothing, leaves no uncertain mutation, bounds
  diagnostics and permits corrected discovery. Existing tests retain revoked
  rights, changed authorization revisions and cross-instance refusals.
- 59 focused tests passed, with 473 assertions. Logs:
  `artifacts/agent-lab/validation/test-sdk-feedback-final.log`.
- The before check and corrected after check passed all ten stages. An interim
  check caught a TypeScript narrowing issue (fixed) and a transient unreadable
  directory belonging to the concurrent native upgrade fixture. Final static
  evidence is `artifacts/agent-lab/validation/check-activity-final.log`.

The orphaned local run was recovered through the normal runtime recovery flow.
Its last job was proven successful before restart, and the draft was separately
read back at revision 1, unpublished. The historical uncertain result was
explicitly inspected/acknowledged without replaying actions. Its conversation
and workspace identity remain intact. The worker subsequently saved/stopped
that workspace at generation 3. The actual browser displays `Outcome inspected`
and allows a new request. Private proof:
`artifacts/agent-system/visual/sdk-feedback-restored.json`.

The complete verification pipeline from the previous correction is still
tracked separately in `artifacts/agent-lab/validation/verify-perseverance.log`.
Its earlier general test phase predates this patch. These focused results are
not a claim that the full repository or production deployment is green.
