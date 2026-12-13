# Agent recovery review — 2026-12-13

This report covers the source candidate for Provider 3.2.0, Agents 2.3.0,
Agents operator 1.1.1 and LLM 1.1.1. The release tests pin the preceding
contract bytes as well as the new inventory. Generating these artifacts
does not upgrade running instances.

## Regressions and evidence

- `packages/features/agents/tests/execution/paused.test.ts` covers cancellation
  while waiting for model or review settlement and a concurrent cancellation
  winning the final revision race. The owner can prevent automatic resumption.
  A missing usage receipt can still prevent a new turn. Cancellation never
  undoes external effects. Oversized retained authority is refused before
  rotating history or reserving a run.
- `packages/runtimes/ulvia-provider-server/tests/composition/pi/review.test.ts`
  exercises real Pi sessions with synthetic model and CMS responses. After a
  review interruption, the saved completion proposal survives. A confirmed
  success uses the receipt. A confirmed local timeout starts another review
  with a new request ID. Each case executes the draft operation once. Neither
  case measures a live model's quality or cost.
- `packages/features/sandbox/tests/pool.test.ts` runs 10,000 simulated
  allocation/deletion cycles. Fewer than three entries remain in the active
  allocation and no charges remain. A second owner cannot reuse the first
  identity. Injected compute and storage settlement failures are retried.
  The worker filesystem tests exercise encrypted records across reopening.
  Retired identities still occupy storage. This run did not provision KVM guests.
- `packages/runtimes/ulvia-provider-server/tests/composition/workspaces/admission.test.ts`
  exercises 10,000 sequential operations. The routing map holds one bridge
  during each poll and zero on return. The companion bridge test checks live
  authorization before the bridge is retired.
- `packages/features/agents/tests/conversation-window.test.ts` covers
  overlapping history, ownership, archived run membership and revocation.
  Each nonempty snapshot page adds one indexed lookup projecting up to two
  keys, then one exact encrypted record read after current ownership checks.
  The opaque cursor follows storage order. The UI displays snapshot revisions.
- `packages/runtimes/ulvia-provider-server/tests/provider-contracts/operator/`
  covers separate credentials, disabled access, malformed cursors, repeated
  pages, a 17,001-entry synthetic pagination walk and a four-item file export.
  The operator retains the current conversation and diagnostic evidence API.
  Historical conversation windows are accessible via the owner API. The
  operator export does not include those windows as a separate dataset.

## Reproduction

Run `bun infra/agent-platform/studio/archives.journey.ts` from the repository
root. Chromium loads the actual Studio assets with all network requests
intercepted. The test visits an archive, checks inert message rendering,
loads a run, switches conversations during a delayed response, recovers the
first draft and submits the AELF request once. A workspace read then fails.
The active conversation remains visible. This does not browse or replicate
the remote site. While a task runs, a normal two-second refresh performs one
conversation inspection instead of also listing conversations and reading
workspace metadata each time. Workspace metadata refreshes at 15-second
intervals and on completion.

For the private storage regressions, use a dedicated disposable MongoDB
database server and set both URL variables below to its connection string.
The tests create isolated databases and drop them on completion.

```bash
test -n "$TEST_MONGO" || exit 1
suite=./packages/runtimes/ulvia-provider-server/tests/composition
ULVIA_RUN_PI_MONGO=1 ULVIA_PI_TEST_MONGO="$TEST_MONGO" ULVIA_DIAGNOSTICS_TEST_MONGO="$TEST_MONGO" \
  bun --no-macros test "$suite/diagnostics" "$suite/execution/capacity/workspaces.mongo.test.ts" \
  "$suite/continuation/pi-receipts.mongo.test.ts" "$suite/continuation/journal/codec.mongo.test.ts" "$suite/pi/store.mongo.test.ts"
```

MongoDB 7.0.37 passed all ten tests. The evidence fixture measured four
database operations for a one-item listing and two for a part read. The
focused non-native run passed 121 tests across 31 files. These counts apply
to the focused suites only.

## Deployment considerations

The [diagnostic export guide](../development/agent-diagnostics.md) describes
the separate Provider credential. Existing log credentials cannot export
conversation data. Recognizable credentials are masked but private messages,
attachments and feedback can still contain sensitive information.

The [Linux workspace guide](../development/agent-linux-workspace.md) describes
the worker boundary. Physical host isolation, snapshot recovery on a real
host, production capacity, image rollout and long-running external model
evaluation require independent validation.

## Validation outcome

The ten static checks passed. The first complete `bun run verify` reported
two failures in its main test batch. The inventory assertion still counted
51 targets before the two archive queries, and a bridge test attempted
authorization after execution had already released the bridge. The corrected
tests check both new query identities and authorization during the poll,
followed by immediate release.

The entire failed stage was then rerun with the original environment.

```bash
ULVIA_RUN_FORMS_MONGO=0 ULVIA_RUN_FORMS_JOURNEY=0 bun test ./quality ./tests ./packages
```

The rerun passed 5,276 tests with 188 skipped and zero failures. All remaining
verification stages passed, including upgrade recovery, publication, multi-site
routing and TLS. The original aggregate command retained its nonzero exit
status. These are results from separate invocations.
