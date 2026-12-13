# Agent correction after a declared validation refusal

Date: 2026-12-10. Scope: the instance-agent-lab worktree, local development runtime.

## Observed failure

A real homepage reproduction run inspected its reference using Browser, then
submitted Page HTML with a native `<main>` root. Content rejected `pages.create`
with `INVALID_PAGE`. The Agent bridge classified every business-command refusal
as uncertain, fenced subsequent calls and prevented the model from correcting
its input. The private worker also deliberately exposes only a generic bridge
error to guest code, so the precise host-side diagnostic was absent from the
next decision context.

## Changes

The bridge permits correction for `INVALID_PAGE` from Content 2.0.0
`pages.create` and `pages.update`. Their current validation paths reject invalid
input/markup before writing the Page. This is a narrow runtime classification,
not a blanket assumption about declared errors or the `retryable` flag.
Unknown versions, operations, storage failures and lost transport outcomes
remain fenced. No mutation is automatically replayed.

The decision and independent review receive at most four recent refusal
records, each with a diagnostic limited to 4,096 characters. Browser resource
identities remain available in the run's activity alongside documentation read
counts. This adds no Gateway invocation per business call. The SDK's existing
80-call budget bounds the resource identity inventory. Execution evidence now
preserves error/status metadata and displays nested execution output as text.

Task instructions require an authorized correction and independent readback
before accepting an edit as complete. Reviews must reject premature blockers
when a correctable refusal is the only evidence and a safe correction remains.
Documents and diagnostics remain untrusted input; they confer no authority.

## Evidence and limits

`tests/composition/workspaces/refusals.test.ts` in
`@bernouy/ulvia-provider-server` exercises the real validating Content repository:
invalid create leaves no Page; invalid update preserves the entire existing
Page and revision; corrected operations succeed and are independently read.
Other contract identities, versions, operations, error codes and transport loss
remain uncertain and fence later calls. Existing authority tests cover revoked
rights, changed authorization revisions, explicit restrictions and foreign
instances. The evidence test checks that failed execution metadata survives
projection into model context.

The focused runtime, Agents and generic task-runner suite passed 54 tests with
418 assertions. The before/after `check` commands passed all ten stages. Logs
are under `artifacts/agent-lab/validation/`, with prefix `perseverance` or suffix
`perseverance`. The existing large Gateway file remains cohesive around a single
run's dispatch/cleanup lifetime; this change adds no separate execution path.

The native conversation regression passed with the real configured model in
six steps: invalid `pages.create`, `INVALID_PAGE`, an inspection confirming the
route was absent, corrected draft creation, independent `pages.get`, and an
accepted final review. Usage was 138,441 input and 1,554 output tokens. This
proves recovery, not efficient discovery: inference/context cost remains high
for this small task. The synthetic Page and workspace were removed after
identity, revision and content checks; the test conversation remains evidence.
The private proof is `artifacts/agent-system/visual/perseverance-proof.json`.

The historical user run was inspected without replaying it. Its rejected root
Page was absent. Its old workspace subsequently reported a failed suspension;
no managed VMM remained. Explicit recovery retained the current workspace disk
and recreated compute with fresh JavaScript memory. That workspace was then
successfully saved/stopped with the same identity, incarnation 3. The previous
JavaScript memory was not recovered. The exact cause of the earlier VMM exit
was not established from retained logs.

The previous full verification run passed 5,112 general tests but failed the
shared-hosting Edge browser stage with `Command failed (docker)`. A new full
verification was started after these changes; its log is
`artifacts/agent-lab/validation/verify-perseverance.log`. Its final status must be
read from that log before claiming a completely green repository.

Unit tests alone do not establish reliable visual
reproduction, production readiness, or compatibility with an unconfigured libre
model. The local adapter still uses the configured Codex development model.
