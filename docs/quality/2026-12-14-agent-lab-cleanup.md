# Agent laboratory cleanup

Review date 2026-12-14. Base revision `fb97244db` on `v1.0.28`.
The isolated task branch is `codex/agent-lab-cleanup`.

## Source changes

The standalone agent prototype, its backend, UI, orchestration, dedicated Browser
image and instance-specific application/Studio/workspace scripts were removed.
Their prototype-specific tests were removed with those implementations.

[Sandbox infrastructure](../../infra/sandbox/README.md) retains four responsibilities.
Pinned Firecracker assets and filesystem helpers live in `firecracker/`.
The minimal JavaScript guest lives in `compute/`. The Linux image recipe lives
in `workstation/`. The bundle, local provisioner and service template live in
`worker/`. Thirteen guest, image, protocol and ownership inputs retain their
original bytes. Existing immutable workstation assets were reused for provisioning;
the complete workstation image was not rebuilt during this cleanup.

The old archive browser scenario, atomic quota proof and jailed snapshot proof
are maintained integration tests. Binary extraction and image ownership tests
moved alongside them. The browser and quota scenarios now run through `verify`.
KVM snapshot acceptance remains explicit opt-in and was executed on this host.

Current instructions are in [agent development](../development/agent-platform.md).
The earlier laboratory/application notes are preserved as dated reports.
Unused root development dependencies and obsolete Knip entries were removed.

## Validation

- Initial `bun run check` passed all ten checks before edits.
- Final static verification passed all ten checks.
- Final general suite passed 5,786 tests, skipped 345 tests and had zero failures across 1,677 files, with 81,326 assertions.
- The focused Studio, Mongo quota, image ownership and extraction run passed four tests. The native KVM case was explicitly run separately and passed 18 assertions.
- The generic worker native journey restored JavaScript state and a file after restart.
- The relocated worker bundle built successfully. The provisioner started and reopened the same private worker with identical pins. That worker was stopped afterward.
- The full verification's native Source/Gateway/Mongo group passed 336 tests. Forms, publication, two-Edge hosting, cold backup/rollback and fresh/restart TLS journeys passed.
- The fixed command-plan test passed its six cases. The final general run includes the updated expectations for the newly mounted integration tests.

## First-pass failures and replays

The initial `bun run verify` returned nonzero in three diagnostic stages.
The command-plan assertion still expected the earlier scenario list and was
updated for this task.

The historical upgrade first timed out on a hidden login input before migration.
An isolated fixture displayed that form normally. The complete unchanged
historical upgrade then passed with 272 assertions and exit zero.

The Accounts journey first returned `REVISION_CONFLICT` while activating a workflow.
Its first replay process was terminated with exit 143 before an outcome.
Only the seven containers and networks of that interrupted fixture were removed.
A subsequent unchanged replay passed with 142 assertions and exit zero.
The causes of these two intermittent first-pass failures remain undetermined.

An intermediate general replay used an overly restrictive launcher `umask 077`.
That changed an intentionally public test directory into a private directory and
invalidated one cache-permission assertion. The launcher was corrected to the
normal `umask 022`. Both cache tests and the complete final general suite passed.
The permission checks themselves were preserved.

All verification components passed across the complete run and recorded replays.
A single fresh monolithic `verify` exit-zero run is not claimed.

## Boundaries and remaining guidance

Production request handlers and published Source definitions were unchanged.
This cleanup added no business-request network calls or persistence operations.
Private instance data, keys, conversations and existing test services were preserved.
The removed code and its historical validation remain available through Git history.

The local provisioner retains its cohesive 189-line identity, configuration and
process lifecycle logic. Its existing size warning remains reviewed guidance.
The full Linux image rebuild and reference-site reproduction were outside this
cleanup's validation. Native snapshot acceptance demonstrates the specific tested
isolation and restoration conditions. A complete sandbox security audit remains separate.

Private logs and receipts are under `artifacts/agent-cleanup/` in this worktree.
