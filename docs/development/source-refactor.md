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
| 4 | Source-native SDK and execution without mandatory projections | Native admission, compilation and standalone loading validated; Gateway/model cleanup pending |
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

## Source SDK runtime evidence

- `compileSource` links captured implementations directly. `createSource` mounts
  the shared receiver using the exact Source identity, without creating or
  admitting an independent Provider manifest. The public entry is `./runtime`;
  `./provider` and `sourceExecutionManifest` are removed.
- Native `resolveSource` preserves exact declaring owners through the complete
  lineage, verifies admissions and coordinates, and limits lineage to 24 nodes
  and 32 MiB. A three-node chain performs two ancestor reads.
- Native reference checking preserves dependency witnesses and delegation-origin
  checks before service projection. Normalization retains dependency order/ranges;
  code-owned and declared policies must agree. Optional absent witnesses are
  allowed; they do not prove an executable installation exists.
- SDK/Source suite: 272 passed, zero failed, 1,208 assertions. This includes
  signed calls, input-dependent schema resolution, invalid/foreign writes,
  dependency/permission refusals and compile-time service compatibility.
- Receiver/Gateway/durable-worker callers: 119 passed, zero failed, 531 assertions.
- Full static `check`: ten passed. No additional network/storage operation was
  introduced on invocation paths; the shared receiver retains scope checks,
  authorization, durable adapter preflight and borrowed resource ownership.
- Internal admission/API projections and current grouped host descriptors still
  exist. This gate does not claim their removal, independent deployment or mTLS.

## Native admission and description compilation evidence

- Source releases use identity-independent capability/connection types. Admission
  parses those fields directly, verifies exact native ancestors and assets, and
  rejects inherited capability/event redeclarations, overlapping routes and unknown
  delegation origins. Parent IDs and versions validate before any parent download.
- `compileSourceDescriptions` snapshots metadata, Zod schemas, documents and fixture
  bytes synchronously and emits canonical Sources directly. Conflicting immutable
  coordinates refuse; identical coordinates deduplicate. No Contract/Provider
  artifact is admitted to compile a description.
- Native admission and description compilation each perform one Source hash for
  the no-asset/no-parent control. Transitional Gateway views are explicitly lazy:
  one additional API hash on first use, shared pending loads, no additional hashes
  on warm use, failed-load cleanup and immutable results are regression-tested.
  Cache ownership follows weak admitted-Source keys; each Source has at most one
  pending view load. Native lineage retains its 24-node/32-MiB bound.
- Runtime artifact creation snapshots caller arrays and code claims before awaits.
  Live mutation after invocation cannot change the emitted support claims.
- Shared-engine/caller acceptance: 860 passed, zero failed, 3,680 assertions.
  The final focused run after the direct JSON delegation guard passed 292 tests
  and 1,333 assertions. Static checks passed all ten stages.
- Generated canonical descriptions and implementation pins still match the
  integrated baseline. No separate performance measurement campaign was needed;
  tests count hashes/ancestor reads and exercise cache ownership and refusal paths.
- Normal Gateway execution/storage still consumes explicit transitional views.
  Source-only public APIs, native installation/report state, independent deployment,
  mTLS and the final candidate's native upgrade proof remain unfinished gates.

## Standalone runtime loading evidence

- `createSourceArtifact` emits exact Source metadata in ancestor order from the
  code-owned build. `loadSource` verifies the shipped artifact and returns a
  code-owned build for `createSource`, without authored IO or Zod compilation.
- Standalone loading requires exact code-owned dependency/delegation policy.
  The transitional aggregate loader also checks code requirements against Source
  declarations and resolves witnesses; host-wide requirements remain explicit in
  the complete Source description until aggregate composition is removed.
- Service ports remain inferred through loading. Corrupt metadata, unsupported
  versions/coverage, changed digests and weakened/extra standalone authority
  refuse before any service projection or handler registration.
- SDK/Source/durable-adapter/generated-metadata acceptance: 300 passed, zero
  failed, 1,382 assertions. Final standalone policy/type/reproducibility checks:
  17 passed, zero failed, 109 assertions. Static checks passed all ten stages.
- The artifact test remains cohesive at 180 lines; its successful load, exact
  ancestors and refusal cases exercise one public lifecycle rather than duplicating
  implementation details. No directory-fanout error was introduced.

## Persisted identity constraints for the next gate

The storage change must account for more than catalogue field names:

- `ulvia_provider_keyed_receipts` stores only hashed IDs/fingerprints, state and
  terminal outcomes. Its command identity includes provider/instance/site/API/
  version/capability/key; its principal fingerprint also includes authority aliases,
  machine/delegation and connection identity. A scan cannot recover those original
  scopes from hashes to invent replacement keys.
- `ulvia_provider_operations` retains exact invocation contexts and has unique
  indexes over site/API/version/capability/idempotency key. Those contexts and
  indexes require an explicit conversion and unchanged replay semantics.
- User aliases are persisted under an authority identity shared across sites.
  Replacing that authority with a new Source identifier would create different
  aliases and change receipt fingerprints. Preserve opaque identities explicitly;
  do not implement runtime lookups trying several historical scopes.
- Native acceptance must replay successful keyed commands and completed operations
  after migration, prove no duplicate business side effects, and recheck denied
  replays and cross-instance access. These constraints are recorded before changing
  installation, identity or journal storage; their migration is not yet implemented.
