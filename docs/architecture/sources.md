# Sources

A Source is one immutable public description of an API and its implementation
connection policy. It contains capabilities, schemas, HTTP bindings, documents,
fixtures, outbound requirements and optional delegation. It contains no executable
code, credentials, installation state or runtime readiness report.

`@bernouy/ulvia-sources` owns admission, canonical identity, exact parent pins,
hostnames and comparison. `@bernouy/ulvia-sdk` exposes `defineSource`,
`implementSource`, `compileSource`, `compileSourceDescriptions` and `createSource`.
The [signed SDK journey](../../packages/platform/sdk/tests/sources/journey.test.ts)
shows host-owned authentication, authorization and service injection. Hosts can use
`sourceExecutionManifest` from the SDK `provider` subpath to construct the existing
readiness report without accessing SDK internals or publishing a second artifact. The
[input-dependent schema journey](../../packages/platform/sdk/tests/schema/resolution/gateway.test.ts)
runs through both Source and retained Provider authoring APIs. Dynamic descriptors
remain bounded, authorized and sealed by resource/version; a SQL query is not
implemented by this change and its static TypeScript return type cannot be inferred
from an arbitrary runtime string.

## Identity and execution

A Source has `sourceId`, `version`, `digest` and `hostname`. Its exact parent pin
references another Source digest. Requirements name Source/capability identities
and version ranges. Parent and mandatory dependency witnesses must be available
before a new publication; an exact immutable retry remains readable after withdrawal.
Stable capability/event identity and version-evolution checks still apply.

Private API and Provider projections reuse the existing schema, Gateway and
selection engines. A private implementation projection carries the complete Source
pin, including its hostname. Connection metadata is excluded from the private API projection. Publishing a
changed immutable Source still requires a new release version and its exact API
release pin, even when the API schema shape is unchanged.
The runtime never guesses a Source from an ordinary legacy catalogue read.

`@bernouy/repository/sources` provides memory/filesystem catalogues;
`@bernouy/repository/sources/mongo` provides Mongo persistence. Catalogue persistence
lives under `repository/sources/releases/`. Immutable metadata/assets are separate
from mutable publication withdrawal. `@bernouy/repository/sources/execution` is the
host-facing execution projection boundary. Installed and locally published Source
API witnesses are combined without falling back to an old contract catalogue.

The official bootstrap publishes 25 Sources and three workflows, including the
[instance agent Sources](agent-platform/sources.md). The grouped
`execution-host.json` is private image metadata. The first Source epoch keeps the
existing physical Provider process, authority IDs, Gateway routes and receipts.
Independent Source processes, PostgreSQL and mTLS are later work. The optional
agent execution profile uses separate sandbox workers.
The retained explicit contract/provider authoring and artifact-transfer tools do
not create executable Sources automatically. New official publication and ordinary
runtime import use complete Sources.

## Shared-host report handshake

Source connections probe `GET /ulvia/report` with exactly `sourceId`, `version`
and `digest` query parameters derived from the approved immutable Source pin.
The report transport and the Provider surface share a bounded path parser;
unknown, incomplete and duplicate selectors refuse before credential dispatch.
The authenticated instance must have that exact Source in its execution plan and
image support matrix, its admitted Source metadata must match, and its API must
be mounted. The response carries the Source implementation projection's exact
identity and digest. Normal report validation still enforces account, build,
manifest and implementation pins. Preview, approval, reconnection and observation
refresh retain the same approved selector.

The unqualified report continues to describe the private grouped execution host.
During Source pairing it supplies connection-control readiness only, after
checking the same observed instance/account and exact mounted Source API. Its
other implementations never expand the Source's approved outbound requirements,
selections or grants. The existing connection-control capability must match its
locally admitted exact release. This bridge retains the existing shared process;
it does not introduce independent Source runtimes.

A Source-specific report adds one exact metadata lookup and a canonical manifest
hash to the host report path, without loading documentation or fixture assets.
Source pairing adds one bounded host report probe; reports retain the ten-second
request deadline and 256 KiB response bound. Ordinary business dispatch and the
unqualified native report have no additional catalogue read from this change.

## Stable hostnames

The internal identity is `<encoded-source-name>.<encoded-namespace>.cluster`.
For example, `ulvia/cms.content` maps to `cms--dcontent.ulvia.cluster`.
Dots and hyphens use distinct reversible encodings; labels that exceed the DNS
label limit use a full SHA-256 base32 label. Admission rejects another Source's
`.cluster` identity, URL/port/IP syntax, wildcards, uppercase and trailing dots.

Canonical external DNS names are also accepted. Connection origins remain an
explicit policy; an address grants no installation or account authority. A
`.cluster` connection origin must belong to that same Source. This stable name is
a reference, not a promise that this first pass provisions per-Source DNS records
or independent listeners. The bundled host retains its explicit transport origins.

## Bounded reads

Filesystem Source pages hydrate only their selected metadata and no documents.
Mongo pages select bounded pins before loading metadata, though catalogue-wide
pagination currently sorts unwound Source heads. Exact reads use a verified cache
bounded to 128 entries/16 MiB. Remote execution inventories are limited to 512
Sources and 32 MiB, use four metadata downloads at once and a 20-second deadline.
A cold execution inventory costs one catalogue request per 100 entries plus one
metadata request per Source, before any exact-parent fetches. Warm small inventories
reuse verified admissions; inventories larger than the cache can require reloads.
No claim of a constant-cost full execution inventory is made.

See the [migration runbook](../development/source-migration.md) for the explicit
cold conversion and rollback boundary.
