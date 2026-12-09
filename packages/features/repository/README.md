# @bernouy/repository

Feature-owned release catalogues, Provider installation/selection workflows,
collection admission, publication and authored-source build tooling.

Contract language and generic Provider models belong to Platform:
`@bernouy/ulvia-contracts` and `@bernouy/ulvia-providers`. Live invocation belongs
to Gateway. This feature chooses no runtime environment or production adapter.

## Public boundaries

The root is type-only. Use explicit exports from [package.json](package.json):

| Export group | Responsibility |
| --- | --- |
| `./features/{authoring,repository,installations}` | SDK features, default execution and injected structural ports. |
| `./contracts/*` | Mutable release catalogues and memory/Mongo persistence. |
| `./providers/*` | Manifest catalogues, approvals, observations, selections and source clients. |
| `./collections/*` | Admission, compilation, installation, content projections and asset/text readers. |
| `./repository/*` | Namespace authority, source preparations, publication, storage and discovery. |
| `./upgrades`, `./upgrades/mongo` | Reviewed switches, durable intents and write fencing. |

These are export families, not wildcard imports. The manifest declares exact
subpaths. Network/persistence adapters are composition-root imports; collection
compilation is isolated under `./collections/build`.

## Guides

- [Repository and Gateway overview](../../../docs/providers/README.md).
- [Provider administration](src/providers/README.md) and [workflows](src/providers/workflows.md).
- [Collection APIs](src/collections/README.md) and [authoring format](../../../docs/blocs/collections.md).
- [Repository publication/storage](../../../docs/architecture/community-repository.md).
- [Reviewed release upgrades](../../../docs/architecture/release-upgrades.md).
- [SDK feature model](../../../docs/development/sdk-authoring.md).

Invalid authored-source preparation returns structured diagnostics. Registry
publication rechecks account/namespace authority, immutable bytes and evolution;
admission or a runtime report never approves an installation. Mongo contract
publication rejects fixture assets until separate byte storage is supplied.
The reference filesystem adapter targets one shared local root, not multi-replica
network storage. [AGENTS.md](AGENTS.md) defines implementation invariants.
