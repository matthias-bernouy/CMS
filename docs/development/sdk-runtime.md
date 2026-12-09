# SDK runtime artifacts

The official Provider executes its selected SDK feature capabilities from
trusted build metadata shipped with their executor code. Installed catalogue data
never grants executable support by itself.

## Build and deployment

`compileOfficialFeatures` compiles the surface's single implementation inventory.
`createImplementationArtifact` emits `ulvia-sdk-runtime/v1`: canonical contract JSON,
exact digests and complete implementation claims. Executable callbacks (including feature error policies), service
instances and document/fixture bytes are absent.

The CLI bootstrap generator emits `dist/bootstrap/feature-runtime.json` from the
same compilation that supplies contract releases and manifest claims.
`infra/bootstrap.ts` copies it to the surface's
`dist/generated/runtime.json`. This is generated code-owned metadata ignored by
Git; regenerate it with `bun run build`, never edit it.
The source inventory is `src/capabilities/features/inventory.ts`; the build compiler
entry is `src/capabilities/features/build.ts`.

The same generation prepares these package-owned outputs:

| Package | Generated metadata |
| --- | --- |
| `@bernouy/ulvia-provider` | `dist/generated/runtime.json` |
| `@bernouy/ulvia-provider-server` | `dist/generated/supported-releases.json` |
| `@bernouy/cms-edge-server` | `dist/generated/supported.json`, `dist/generated/routing-contract.json` |

`build`, `check`, `verify`, `ulvia` and `test` prepare metadata before consuming it.
Image builds also generate it before TypeScript; the Edge build does not depend
on committed outputs or an earlier Provider build. `clean` removes all package
`dist/` directories. After cleaning, use the maintained commands above; direct
`bun test` or native runtime startup requires generation first. Missing artifacts
fail through their static imports; startup never regenerates or downloads them.

Historical canonical releases are different: the reviewed source file
`src/capabilities/features/compatibility/retained.json` stays in Git. It cannot be
reconstructed from current definitions and is not rewritten by generation.

Explicit retained attachments may project compatible additions from success and
declared error outputs. The SDK checks schema compatibility and sensitivity at
attachment, validates both the original and host-formatted error payloads against
the current executor schema, then projects and validates the selected historical
schema. Error codes, retry policy, access and bindings still require exact parity.
Causes remain private and never become projected error fields.

The Provider image ships that metadata with its source modules. Runtime startup
neither opens authored Markdown/fixture directories nor converts Zod schemas.
Source documents are needed by the build and published separately as verified assets.
A ready instance remains independent from its original installation kit.

## Attachment and selection

`loadImplementations` captures executor factories, lineage and policy before awaits.
It checks the bounded artifact shape, verifies canonical contract bytes/digests,
resolves exact parents and checks source identity, complete capability coverage,
access/behavior/error codes and implementation claims. Schema compatibility is
established by producing metadata and code together during the build; this API is
not a verifier for arbitrary executor code or remotely supplied TypeScript.

Limits are 512 contracts/implementations, 1 MiB per canonical contract and 64 MiB total
UTF-8 metadata. Required fields, format version and coordinates have no implicit
fallbacks. Corrupt, duplicate, oversized or mismatched artifacts fail before service
construction. No document/fixture asset hydration occurs during attachment.

`loadOfficialFeatures` caches one verified attachment per process. Mounting receives
exact approved `{ contractId, version, digest }` pins from the instance installation plan.
The existing execution support matrix remains required. A source feature missing its
runtime service refuses mounting; disabled features require no service. HTTP routes
and validators come from admitted artifact metadata. Source definitions supply their
captured default executors and private error ownership.

`loadCompatibleImplementation` explicitly attaches a retained canonical release to
one current code-owned implementation. It compares every retained capability’s
execution signature (access, behavior, schemas, effects, bindings/tools and errors)
before creating a runtime plan. Documentation and explanatory text do not grant
execution. The official surface accepts only its fixed shipped retention list,
caches those verified attachments and uses `selectImplementationBuilds` to select
exact pins across current/retained builds. Conflicting or ambiguous coordinates
fail before handlers mount; different instances may retain different historical
digests independently. This is an explicit host compatibility decision, never
remote executable loading or an automatic SemVer fallback.

## Domain authorization before replay

A default capability may declare `authorize({ input, services, context, fail })`.
The hook uses the same captured service projection as `execute`, runs after admitted
input validation/host authorization and before any durable receipt access. It is
also used by local `executeCapability`; local callers still own authentication and
host authorization. Alternative implementations own their complete domain policy.

Secrets uses this hook for keyed create/rotate. A fresh credential read checks
namespace write permission before every invocation, so revocation/expiration or a
foreign namespace refuses before a receipt lookup. Domain service methods retain
their own checks for direct callers. A successful new create/rotate performs two
namespace credential reads and one value write; replay performs one credential read
and no value write. A rejected replay performs one credential read and no receipt IO.

Namespace/key creation returns credentials and is unkeyed. HTTP authentication,
administrator policy and official error localization remain in the Provider host.
Synchronous receipt bounds and operation counts are specified below.

## Durable commands and operations

The host supplies `executeKeyed` for synchronous keyed commands and an
`operations: ProviderOperationAdapter` for default durable operations. There is no
SDK in-memory fallback. Operation `execute` returns a terminal JSON DTO; the
adapter returns the public handle, owns queue/leases/receipts and rechecks scope,
exact version/digest, selected binding evidence and persisted input after restart.
Missing binding metadata is refused, never replaced with an invented Request.

Workers preserve declaring error policy and host failure presentation before
persisting terminal results. They check cancellation before/after business work
and validate terminal output. The operation port owns its receipts once; default
operations are not wrapped in synchronous keyed receipts. Complete alternative
operation implementations retain their handle-returning API and own lifecycle.
Stream-backed operations require such an alternative implementation.

`registerProviderHandlers` mounts all compiled implementations unless exact
`options.implementations` are supplied. Unknown/duplicate pins fail before service
construction; an empty selection mounts nothing. Only mounted capabilities project
services or require durable ports. `createProvider` always mounts its complete
manifest. Mounted host authentication/authorization applies to every invocation.

## SMTP replay and uncertain delivery

The runtime claims a Mongo receipt with majority journaled writes before sending.
Keys bind Provider, instance, site, concrete contract/version and capability.
A fingerprint binds the input and authenticated principal; reusing a key for a
different message or actor refuses without another send. The parent alias and
concrete SMTP route share the same concrete execution receipt.

A completed result or declared failure replays after runtime recreation. A pending
receipt never expires or transfers ownership. A crash after SMTP acceptance but
before completion leaves delivery uncertain and refuses automatic resend. This
avoids silently duplicating mail; it does not promise exactly-once SMTP delivery.
No operator resolution API is implemented yet. Reconciliation requires checking
the external delivery outcome before deliberately initiating a new command.

Receipts retain hashes and small outcomes, never mail bodies or SMTP credentials.
They are not automatically pruned because expiry would permit duplicate sends.
Each instance admits at most 128 pending executions in memory; receipts have a
16 KiB outcome bound. A successful new command uses one insert and one update;
a replay or conflict uses a duplicate insert attempt and one indexed lookup.
SMTP adds no receipt scan, process cache or extra authentication/authorization pass.
The synchronous JSON adapter covers Emailer send and Secrets creation/rotation.
Secrets adds a fresh namespace permission check before receipt access, including
replay. Streamed keyed commands and general receipt administration remain outside this adapter.

## Evidence

SDK runtime-artifact tests cover missing source assets, absent schema conversion,
corruption, budgets, source mismatch and denied replay. The surface starts a fresh
bundle from generated metadata without source compilation/document directories.
Secrets HTTP tests cover all 13 capabilities, refused mutations, cross-instance and
namespace access, revoked keys, bounded lists and safe error presentation. Runtime
receipt tests use the real Mongo adapter with an atomic collection double to verify
replay after executor recreation and refusal before receipt lookup after revocation.
