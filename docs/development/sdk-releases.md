# SDK release workflow

The official contract catalogue, Provider manifest and runtime metadata come from
one SDK implementation/template inventory. Feature schemas and documentation are
authored with the [SDK feature model](sdk-authoring.md); runtime behavior is
specified by [runtime attachment](sdk-runtime.md).

## Official sources

- `packages/surfaces/ulvia-provider/src/capabilities/features/inventory.ts` selects
  complete implementations and separately published protocol templates.
- Each feature owns its contract version. The surface's
  `src/exports/provider/definition.json` owns manifest identity, version and provenance.
- `infra/releases/ulvia.release.ts` is the trusted local preparation entry.
- `compileOfficialFeatures` and `compileOfficialManifest` generate admissions and
  exact manifest claims; `registerOfficialFeatures` mounts approved pins.

A template such as `provider.cms-instances` may be admitted without an execution
claim. Adding an implementation requires a complete inventory entry and injected
service ports. Missing selected services or unsupported exact digests refuse;
there is no parallel family registrar or handwritten claim list.

## Build outputs

```sh
bun run build
```

Bootstrap and manual preparation share `prepareOfficialResources`. The build
captures documentation/assets and the Provider snapshot, emits runtime metadata,
then compiles TypeScript and Content browser assets. It changes no personal release
cache or running instance. [Runtime artifacts](sdk-runtime.md#build-and-deployment)
lists generated paths, preparation rules and attachment guards.

A versioned build additionally seals images, CLI, SDK/plugin and the official
catalogue under `artifacts/distributions/<version>/`. The CLI receipt fingerprints
that exact catalogue. Publication consumes only those bytes, not personal-cache
discovery. Follow [distribution publication](publication.md) for verification,
committed-source requirements, exact-build upgrade proof and remote phases.
Contract versions remain independent of distribution versions.

## Trusted local release modules

`ulvia release <directory>` recognizes `ulvia.release.ts`; `--recursive` discovers
module and JSON resource roots and stops at each owned subtree. A module exports
an async function returning admitted `PreparedResource[]`, whose public type is
exported by `@bernouy/ulvia-cli/releases`. This executes trusted local code;
remote authoring remains data-only. Symbolic modules and ambiguous roots reject.
Collection modules must also retain editable `sourceJson` for new publication.

The batch is bounded to 256 resources and 512 MiB of canonical bytes/assets.
Artifacts are admitted again; contract/Provider history checks precede storage.
Writes are atomic per resource, not across the batch. Retry identical coordinates
after partial storage failure. Existing published bytes are never overwritten.

`push all` separately preflights every non-yanked cached artifact and namespace
credential before uploading in dependency order. A remote failure stops the batch
without rolling back completed publication. Exact retries are idempotent. See
[Repository publication](../architecture/community-repository.md) for authority,
staged transfers and retained collection sources.

## JSON resource sources

JSON contract roots keep metadata in `definition.json` and recursively assemble
one capability per `capabilities/**/*.json`. An inline capability array is rejected
in this source format. Optional `mocks/**/*.json` fragments contain one mock with
its `capabilityId`; mocks inside capability fragments reject. Declared fixture
bytes come from `fixtures/<asset-id>` and must match their metadata. IDs, not paths,
determine canonical assembly order. SDK-authored features use the separate
[feature model](sdk-authoring.md).

Recursive discovery permits at most 4,096 directories and 32 directory levels,
within the batch resource/byte limits above. Collection-specific source syntax
is maintained in [Collections](../blocs/collections.md).

## Version evolution

Compilation does not invent versions or publication timestamps. Change the owning
source version before releasing changed contract/document bytes. Catalogue
publication checks exact identities, SemVer evolution and parent pins; merely
compiling or admitting a release proves neither executable support nor installation.
See [capability lifecycle](../architecture/capability-lifecycle.md) and
[reviewed release upgrades](../architecture/release-upgrades.md).
