# SDK feature authoring

Use `@bernouy/ulvia-sdk` to define contract metadata and typed execution together.
The root performs no IO. Build admission, runtime attachment and release
publication are separate stages; see [SDK releases](sdk-releases.md) and
[runtime artifacts](sdk-runtime.md).

## Feature and capability sources

`defineCapability` owns stable ID, access, behavior, bindings, schemas, declared
errors and named mocks. `defineFeature` owns contract identity/version, parent,
capability list, documents, fixtures and optional domain error policy. It is the
single authored definition: compilation emits the immutable contract projection
without serializing or running executors.

Type ports once with `capabilitiesFor<Services>()`, which returns the typed
capability definer. Capabilities may implement
`execute({ input, services, context, fail })`; schemas infer input, result and
failure types. Larger bodies may call core functions. Public DTOs derive from
schemas; persistence records stay internal. Follow each feature's local source
layout and declared exports rather than assuming every package has the same tree.

`mocks` belongs to the capability, not a scanned directory. Named scenarios may
share inputs; admission validates success/error payloads, codes, fixture
references and unique IDs. Binary mock leaves use `{ assetId }`; explicit
`fixtures: [{ id, mediaType, bytes }]` are snapshotted before asynchronous hashing.
Fixture bounds are 16 MiB per asset and 64 MiB total per contract.

A specialization references its parent feature with `extends`. Compilation derives
the exact parent pin and keeps declaring ownership for inherited capabilities;
duplicate/redeclared IDs and ambiguous inherited routes reject. Use
[contract evolution](../architecture/capability-lifecycle.md) for publication rules.

## Schema profile

The SDK accepts strict objects, bounded arrays/maps, booleans, null, finite
numbers, safe integers, string enums/literals, optional properties and nullable
values. String and map-key lengths follow Ulvia v1 UTF-16 semantics.

| Helper | Use |
| --- | --- |
| `contractString({maxLength, minLength?, enum?, format?, sensitive?, description?})` | Bounded strings with the native contract validators. |
| `contractMap(values, {maxProperties, maxKeyLength, minProperties?, description?})` | Bounded string-keyed objects. |
| `contractBinary({maxBytes, resource?, description?})` | Streamed bytes or native resources. |
| `contractResolved(...)` | Resource-selected schemas; see [resolved schemas](resolved-schemas.md). |

Native Zod string bounds/formats, defaults, coercions, arbitrary refinements or
transforms, unions, recursive schemas and unrepresentable checks reject with
source paths. Readonly wrappers preserve emitted schemas. Literal enum unions
remain inferred alongside explicit bounds. Omission differs from null;
JavaScript `undefined` is not a wire value. Child adapters share node/depth
budgets. The [contract model](../../packages/platform/sources/src/language/README.md)
defines the underlying value and transport language.

## Documents and source assets

Declare an explicit Markdown directory, for example
`documents: new URL("../docs/", import.meta.url)` in `src/feature.ts`, or use an
in-memory `{ "overview.md": markdown }` map. Only compilation scans the directory;
runtime mounting needs no authored Markdown or schema conversion.

Document IDs are case-preserving relative paths including `.md`, and titles come
from exactly one H1. Capability `docs` references and internal links must resolve.
Moving a file changes its contract document ID. Source bytes are captured before
asynchronous hashing; bundled build sources must preserve relative file URLs or
supply in-memory documents. [Contract documentation](../architecture/contract-documentation.md)
owns discovery limits, immutable assets, search and read semantics.

## Default and alternative implementations

`implementFeature(feature, { requires })` captures every own/inherited default
executor. Contract-only features may omit execution, but implementation claims
require complete coverage. Inherited ports compose; incompatible shared ports
reject. An optional `services: host => ({ ... })` projection chooses existing
runtime-owned ports once per mounted effective capability, never during build.

`implementContract(feature, factories)` supplies a complete alternative handler
table. The build checks coverage without invoking factories. Runtime hosts own
adapters, credentials, authentication, authorization, scope and listeners.
[Runtime attachment](sdk-runtime.md#attachment-and-selection) defines exact-pin
mounting; admitted catalogue data alone grants no execution support.

## Domain errors and guards

Default executors use `throw fail(code, payload, { cause })`; alternative handlers
may use `capabilityError(capability, code, payload, { cause })`. Codes and payloads
are inferred and validated for the declaring capability. Private causes never
enter public responses.

A synchronous feature `mapError(cause, capability)` returns `{code, output?}` or
undefined. The SDK captures it before awaits and applies it to default executors
and guards, preserving the original private cause. Inherited capabilities retain
their declaring policy. Explicit/foreign capability failures keep their owner and
skip remapping; alternative implementations own their error behavior. Local
input/output validation stays outside domain classification.

`authorize({ input, services, context, fail })` uses the captured service projection
before every durable receipt/queue access and again for recovered business work.
It does not replace host HTTP authorization. See
[authorization before replay](sdk-runtime.md#domain-authorization-before-replay).
The host's `formatCapabilityFailure` handles localization, safe headers and reason
codes; [Provider HTTP](provider-http.md) owns status/envelope rules.

## Local calls, events and workflows

`executeCapability(feature, capabilityId, {input, services, context})` from
`@bernouy/ulvia-sdk/local` validates synchronous JSON and uses the declaring error
policy. The standalone capability form omits feature policy. The caller owns
authorization and durable effects; invalid input refuses before business work.
Binary streams, declared session effects and operation handles are refused before
execution and require the Provider path. Do not call raw executors on unvalidated data.

`defineWorkflow` at the SDK root and `compileWorkflow` from `./build` use the shared
declarative language. Compilation snapshots definitions, admits graphs and emits canonical bytes; it
neither resolves an instance's resources nor installs/activates a trigger.
`eventsFor` supplies typed publication with host-owned durable intent storage.
See [Events and Workflows](../architecture/events-workflows.md).

Complete examples live in [SDK examples](../../packages/platform/sdk/examples/).
