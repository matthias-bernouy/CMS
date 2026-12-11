# Collection lifecycle implementation — 2026-12-11

Implemented instance removal through `uninstall-collection` and
`uninstall-contract`, Repository version/whole-collection archive and restoration,
and automatic permanent cleanup after configurable retention (30 days by default).
CLI release commands `yank` and `restore` are removed. Infrastructure backup
restoration and existing Repository yank APIs retain their existing behavior.

The authored releases are Installations `2.2.0`, Repository `1.7.0`, and Provider
manifest `2.3.0`. The immediately preceding HTTP contract pins remain explicitly
supported. Existing instance pins require their ordinary reviewed upgrade to
expose the added capabilities.

Agent workflows are documented in
[uninstallation](../../packages/features/repository/docs/installations/uninstallation.md)
and [collection archives](../../packages/features/repository/docs/repository/collection-lifecycle.md).
Runtime limits and recovery semantics are in
[collection lifecycle maintenance](../development/collection-lifecycle.md).

## Validation evidence

| Check | Result |
| --- | --- |
| Initial `bun run check` | 10 passed, 0 failed |
| Final `bun run check` | 10 passed, 0 failed |
| Focused lifecycle/removal/workflow tests | 31 passed, 162 assertions |
| General suite within `bun run verify` | 5,037 passed, 176 conditionally skipped, 0 failed |
| Real browser, Mongo, publication, accounts, Forms and shared Edge journeys | Passed |
| Native system upgrade, rollback and restart | Passed |
| Historical Forms crash-recovery journey | Passed on isolated replay: 254 assertions |
| Real Pebble/Caddy TLS, fresh and restarted | Passed: 37 assertions across both phases |
| Final Provider image build | Passed after the terminal purge-hint recovery fix |

The aggregate `verify` command exited unsuccessfully: the first historical fixture
had an unhealthy Mongo container, and TLS could not allocate a default Docker
subnet. Both affected journeys subsequently passed separately. The TLS replay used
a collision-checked, fixture-only internal `10.253.16.0/24` subnet; no daemon
configuration or unrelated networks were changed. The historical replay used the
same verification candidates and unchanged crash assertions.

Bun's substring test selection also included copies under ignored
`artifacts/worktrees/`. Built-in verification paths and the nested TLS test path
now use explicit `./` paths. Architecture scanning excludes generated `artifacts/`
while retaining checks for maintained source. Regression coverage verifies the
workspace selection and source-policy scope.

The final focused replay additionally covers process death after the deleted-state
rename but before work-hint removal. Reconciliation removes that hint without
rewriting business state. The final static check and Provider rebuild include this
cleanup; the general suite above preceded that last focused recovery change.

Raw local logs are retained under
`artifacts/validation/collection-lifecycle-2026-12-11-94d2d20f/`.
These are checkout validation results, not distribution publication or a sealed
release-upgrade qualification.

## Authority, recovery and work bounds

- [Collection removal](../../packages/features/repository/tests/collections/installations/upgrades/uninstallation/collection.test.ts)
  checks Page references, incomplete inventories, revisions, instance separation,
  uncertain commits, and retries after a cancelled preparation.
- [Contract removal](../../packages/features/repository/tests/providers/selections/upgrades/uninstall.test.ts)
  checks retained consumers, protected contracts, dependency graphs, grants,
  Provider retention and exact receipt replay.
- [Repository lifecycle tests](../../packages/features/repository/tests/repository-filesystem/reads/lifecycle/)
  check ownership transfer, strict input, CAS, pagination, discovery/search,
  retained exact downloads, compatibility evidence, dependency refusals and
  interrupted cleanup. A 26-version test proves 25-version cleanup batches.
- [Workflow evidence](../../packages/runtimes/ulvia-provider-server/tests/provider-contracts/native/authority/workflowUsage.test.ts)
  uses three projected scans per analysis plus event lookups in batches of 256.
  Failed resumable runs and interrupted publications remain consumers. Missing,
  conflicting or over-budget evidence refuses removal; cursors always close.

Completed removal retries perform one receipt lookup when no earlier preparation
was cancelled, with a bound of 32 lookups per resource revision. They do not repeat
usage analysis. Exact collection reads consult current on-disk lifecycle state;
catalogue/search/recipe indexes invalidate on state writes, including uncertain
visibility writes. Idle maintenance does not invalidate warmed discovery.

Purge reads bounded metadata rather than assets and uses the Repository write
lock. Durable visibility precedes replayable file cleanup. Publication checks
retain sealed contract-only history and reserved identities after deletion.
Remote consumers are not a complete usage inventory; exact remote downloads may
stop after permanent cleanup, while instance-installed copies remain separate.

Performance scenarios cover the added capabilities and their refusals/replays.
Static plan/harness checks passed; no new latency or throughput budget measurement
campaign was run. File-size advisories were reviewed: existing store/composition
classes, declarative release data and the ordered purge workflow remain cohesive.
No directory-fanout error was introduced.
