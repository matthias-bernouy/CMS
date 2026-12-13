# Agent workspace admission and snapshot continuation — 2026-12-12

This review covers the local `codex/agent-evidence` candidate at
`http://agent-evidence.localhost:19000`, not a production release. The protected
`agent-fresh:18800` runtime was not probed, restarted or modified.

## Incident and correction

The read-only request in conversation `0fc6d739-5dff-4a99-b372-5fd2377d087a`
failed before task code admission. The instance pool allowed two retained
workspaces and the worker allowed two per owner; both slots held previous saved
conversations. Changing the model did not test this admission path.

The existing operator allocation commands increased retained capacity coherently:

| Setting | Active local value |
| --- | --- |
| Instance retained workspaces | 8 |
| Worker retained workspaces / per owner | 8 / 8 |
| Instance and worker active workspaces | 1 |
| Disk allocation, host and instance | 16 GiB |
| Snapshot allocation, host and instance | 40 GiB |
| Worker retention | 0: retained until deleted |
| Idle suspension | 15 minutes |

Token, request, transfer and history consumption ceilings remain explicitly null.
Measured consumption, reservations, encryption keys, existing snapshots and
conversations were preserved. Physical storage and simultaneous compute remain
finite. A suspended workspace consumes storage but no running VM.

`infra/agent-platform/workstation/provision.ts` now defaults to eight workspaces
per owner. Reopening retains an explicit operator `limits` object, validates it
with the worker's read-only `--inspect`, and still refuses changed worker/image
identity. A real reopen preserved the nondefault one-active-workspace limit.

## Save and restore deadlines

Real save/restore tests exposed independent deadlines that could abort the
response before a sealed snapshot completed:

| Layer | Previous | Corrected scope |
| --- | --- | --- |
| Edge response | 15 s | 360 s for direct administrator synchronous Agents suspend/recover/delete |
| Internal Provider transport | 15 s | 360 s for source-identified synchronous Sandbox lifecycle commands |
| Firecracker snapshot API | 10 s | 180 s for snapshot create/load only |
| VMM API socket startup | 10 s | 60 s for cold/restored VMM startup |
| Private local TCP relay | 30 s idle | 370 s idle; existing 64-connection bound retained |

Ordinary VMM API requests remain at 10 seconds. Other ordinary Gateway requests
retain 15 seconds. The private relay change is an ignored local operational file,
not a published contract change. Source fields select a response budget; they do
not authenticate a request. Existing signed invocation validation, ownership,
current authority checks, authority TTLs and physical cancellation still apply.
Two transport instances share the existing network and issuer. Selection adds
one constant-size predicate per outbound call, with no additional network hop.
Reopening adds one read-only inventory inspection; it does not initialize keys or
repair retained state.

The successful HTTP save took 66.15 seconds. A full encrypted-snapshot restore in
an isolated diagnostic clone took 68.19 seconds. These are local observations,
not performance guarantees. The clone's process was stopped and its separate
working directory removed; original sealed data was preserved. An intermediate
failed resume remains visible in diagnostic history. Memory-loss recovery was
used only for that diagnostic fixture, never for the user's original workspace.

## Actual acceptance evidence

All four real Astra turns used `gpt-6.3-astra`, profile
`development-astra-6.3`, through the Codex development adapter and Pi. These were
CMS SDK executions, not model-only probes:

| Conversation | Successful run | Steps / calls |
| --- | --- | --- |
| `0fc6d739-5dff-4a99-b372-5fd2377d087a` | `485d011d-4926-4800-b3ac-a04cffc6fbb1` | 3 / 4 |
| `5f616ac9-7c84-44b5-b329-0f4a8a46a5ee` | `630ec2b3-44d1-45be-82f2-547041951347` | 3 / 4 |
| `47a4f17a-bffc-46ee-9000-2cd300f007cc` | `d9ce26cd-534a-40a2-ab0b-d1f9698ec1f1` | 3 / 4 |
| Same conversation, restored workspace | `1bd520a2-8c95-42db-b19f-8b8b6a98d7bf` | 3 / 3 |

Each summarized two draft pages and 19 discovered contracts / 310 operations.
Discovery counts do not prove every operation is configured or executable.
Independent before/after hashes of the instance's business-content collections
were identical. Agent activity writes were excluded from those hashes.

The final restored workspace was saved as generation 3. Final read-only health
checks found five suspended workspaces, zero active VMs, eight retained slots and
one active slot; the two checked latest runs were successful. Retention is zero
(no expiry). A host reboot interrupted earlier validation; retained data survived
and only this candidate's runtime was restarted.

The executed source fingerprint is
`sha256:78a68a2efadf9b2d0349cf1ad35c8023799e45ac92f2f5cbf05e78d4f1a4c506`.
Private evidence lives under `artifacts/agent-evidence/workspace-admission/`:
`journey-results.json`, `resume-verified/journey-results.json`,
`driver-restore-probe-final.log`, `final-health.json` and `task-only.patch`.
The patch isolates this task from the inherited dirty prototype.

## Validation and limits

- Initial and final `bun run check`: 10 passed, zero failed.
- `bun run format`: applied and the task-only diff reviewed.
- Focused validation: 107 tests passed, zero failed, 727 assertions across 29 files.
  This covers Foundation Sandbox, workspace pools, Agent workspaces, Edge
  preparation and Provider invocation tests. New negative matrices keep other
  actors, delegated calls, contracts, queries and asynchronous operations on
  their existing response budgets. VMM tests exercise delayed socket readiness,
  short API failure and longer snapshot completion with process/socket cleanup.
- Browser smoke: desktop and mobile, correct model and persistent-retention label,
  no page errors or mobile overflow. Screenshots are retained under
  `artifacts/agent-system/ui/workspace-admission-*.png`.
- Full `bun run verify`: completed with exit 1 in four diagnostic stages.
  The general stage had five 5-second timeouts in Registry receiver, publication
  recovery and CLI maintenance tests. An idle-workspace rerun passed receiver and
  publication recovery, but the three CLI maintenance cases still timed out.
  The Forms Mongo stage initially failed with `MaxTimeMSExpired`; its rerun also
  failed with a timeout and `FORMS_MIGRATION_PLAN_CHANGED`. Native accounts and
  Forms journeys exceeded their 240-second budgets. These are outside the edited
  test files; their causes have not been established by this task. The Registry publication and outage/restart journeys passed. The full native
  Edge browser journey also passed (3,596 assertions), including native captures,
  backup/restore, cold restart and two Edges. TLS also passed on fresh startup and restart (18 and 19 assertions).
  The complete verification must not be reported as green.

The existing cohesive `firecracker/process.ts` remains above 180 lines; splitting
its shared process/channel cleanup was not justified by this small timeout change.
The Provider invocation test remains one coherent budget matrix at 153 lines.
No directory-fanout error was introduced. Cross-owner/cross-instance authorization
behavior was covered by the focused existing suites, not by an additional live
second-tenant experiment. This acceptance does not validate long website
reproduction, every browser action, or production reliability.
