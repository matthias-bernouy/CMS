# Source architecture implementation

This work starts from integration commit `3ed4e9922`. It implements the approved
Source-only model first, then independent Source runtimes. Publication and
production deployment are separate operations requiring the exact release proof.

## Decisions

- A Source combines capability descriptions and implementation connection policy.
  It contains neither executable code nor installation credentials.
- Source releases, runtime builds and instance installations have separate identities.
- Preserve existing Source versions while migrating references. Resetting them to
  1.0.0 must not bypass dependency ranges or rewrite immutable collection releases.
- Keep HTTP binding semantics, schema rules, authorization and exact pins unchanged
  during engine consolidation. SQL-dependent output types belong to Database work.
- Keep generic Gateway execution in Edge. Executable business Sources can own
  independently deployed runtimes; descriptive parents need no listener.
- Normal Source-only operation will have no contract/provider catalogue fallback.
  Known predecessor readers remain isolated in explicit offline migration.
- Preserve published collection v1 bytes. Collection v2 conversion exports drafts
  requiring review and a new release, without automatic publication or installation.
- Cross-Source execution uses the Gateway. Pure shared libraries remain reusable.

## Ordered acceptance gates

| Step | Scope | State |
| --- | --- | --- |
| 1 | Model and migration constraints | Reviewed |
| 2 | Official inventory and version constraints | Reviewed; production inventory remains a deployment preflight |
| 3 | Consolidate Platform language/execution engines in Sources | Validated; native model removal continues in step 4 |
| 4 | Source-native SDK and execution without mandatory projections | Pending |
| 5 | Source-only public APIs and current storage | Pending |
| 6 | Stable namespace/Source DNS and external origins | Existing implementation; review in final model |
| 7 | Explicit known-installation migration, including collection draft exports | Pending updated recipe |
| 8 | Repository-first and cluster upgrade, crash/recovery and cold rollback | Pending new candidate |
| 9 | Runtime boundaries and cross-Source dependency audit | Pending |
| 10 | Independent Content runtime, jobs and browser assets | Pending |
| 11 | mTLS and separate build/publication/deployment artifacts | Pending |
| 12 | Content-only deployment, restart/recovery and remaining runtimes | Pending |

Each executable gate requires focused tests and review. Final acceptance also
requires full verification and native upgrade/recovery journeys for the changed
candidate. Earlier integration evidence does not validate this new implementation.

## Initial evidence

- `bun install --frozen-lockfile`: passed without dependency changes.
- `bun run check`: ten checks passed before implementation.
- Generated baseline: 21 canonical Sources, 19 executable claims. Content and
  Authoring are 2.2.0; Forms and Installations are 3.0.0. Mandatory requirements
  include `^1`, `^2` and `^3`, so version reset is not a metadata-only operation.
- This inventory describes shipped metadata, not a claim that every Source is
  installed or that every private production collection has been inspected.

## Engine consolidation evidence

- The old Platform package manifests are removed; all workspace callers use
  declared Source language/execution subpaths and one Source project reference.
- Source/Gateway/SDK/Repository focused regressions: 845 passed, zero failed,
  3,584 assertions. The Source-only subset passes 103 tests and 356 assertions.
- Architecture, UI contracts, logging, repository shape, formatting, workspace
  typecheck and tooling checks passed. The dependency checker passed after
  removing a duplicate dependency introduced by the package merge.
- Compared with the integration checkout's generated runtime artifact, all 21
  canonical Source records and every implementation pin are byte-for-byte equal.
- Reviewed runtime impact: no additional invocation, storage operation or network
  hop; this gate changes module ownership/imports only. Legacy descriptor models
  and normal legacy Repository APIs still exist and are not marked complete.
