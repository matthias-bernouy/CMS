# @bernouy/ulvia-sdk

Typed Source authoring and runtime assembly for Ulvia. Platform-only definitions
produce immutable Source descriptions and exact implementation claims. Hosts inject runtime
ports, credentials, authorization and durable execution.

This is the authoring SDK. Agents connecting to an existing site use the separate
[`@cyaxis/ulvia-sdk` HTTP client](../client/README.md).

## Public entry points

| Export | Purpose |
| --- | --- |
| `.` | Source/capability definitions, native schema helpers, inferred types, mocks, Events and Workflow authoring. |
| `./build` | Source/Workflow admission, compilation and serializable runtime metadata. |
| `./runtime` | Verified runtime attachment and Gateway HTTP receiver registration. |
| `./local` | Explicit validated local synchronous JSON execution. |

The [package manifest](package.json) defines the complete export map. Root
construction performs no IO. Compilation does not publish releases or run
executors; installed metadata alone never grants execution support.

## Examples

The [Source fixture](tests/sources/support.ts) demonstrates `defineSource`,
`implementSource` and `compileSource`. The [signed Source journey](tests/sources/journey.test.ts)
mounts `createSource` with host-owned scope, authentication and authorization.
Compilation and mounting require no separately admitted Provider manifest.
`createSourceArtifact(compiled)` emits the shipped metadata during build.
At startup, `loadSource(implementation, artifact)` verifies and links that metadata
before `createSource` mounts handlers. Loading performs no authored document/fixture
IO and no Zod schema compilation. Hosts still own listeners, identity, authorization,
durable execution and adapters.
`implementSource(source, { handlers })` supplies a complete typed alternative,
including every inherited capability. Source dependencies and delegation selectors
use native `sourceId` coordinates in descriptions and shipped claims. Its factories receive the alternative's
own dependencies; compilation and loading never invoke them. A Source may declare
no new capabilities when it pins an admitted parent. The
[alternative journey](tests/sources/alternative.test.ts) exercises exact artifacts,
parent API calls, foreign-instance refusal and denied execution.

Default `implementSource(source)` borrows declaring executors and authorization
hooks. Its description must retain each ancestor's exact dependency policy and
any declared delegation policy. Complete alternatives replace those executors
and declare their own outbound policy. Metadata inheritance alone does not
require an alternative runtime to use the parent's services.

Retained feature/Provider assembly remains an internal transition while the
[Source refactor gates](../../../docs/development/source-refactor.md) are completed.
The [example tests](tests/) cover inferred types, exact parent pins, signed HTTP,
cross-instance refusal, binary cancellation and host-owned keyed execution.

```sh
bun run test ./packages/platform/sdk/tests
```

## Reference

- [Feature authoring](../../../docs/development/sdk-authoring.md): schemas, ports,
  mocks, inheritance, documents, errors and local execution.
- [SDK releases](../../../docs/development/sdk-releases.md): official inventory,
  trusted release modules and generated artifacts.
- [Runtime attachment](../../../docs/development/sdk-runtime.md): exact pins,
  generated metadata, durable workers and authorization before replay.
- [Provider HTTP](../../../docs/development/provider-http.md): streamed input/output,
  response effects, representation metadata and declared failures.
- [Resolved schemas](../../../docs/development/resolved-schemas.md) and
  [Events/Workflows](../../../docs/architecture/events-workflows.md).

[AGENTS.md](AGENTS.md) defines implementation invariants.
