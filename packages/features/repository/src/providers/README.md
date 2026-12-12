# Provider administration and persistence

`@bernouy/ulvia-providers` defines immutable provider claims and read models.
`@bernouy/repository` owns local workflows for connecting a CMS to a provider hub. Business setup happens
on the hub; connecting a CMS must not recreate it. Providers consume the
[contracts domain](../../../../platform/contracts/src/README.md) through its export facade.

Administrative workflows and persistent catalogues remain in this feature;
shared models and read ports live in Platform.

## Public entry points

| Export | Current responsibility |
| --- | --- |
| `@bernouy/ulvia-providers` | Immutable manifest parsing, admission and digest |
| `@bernouy/ulvia-providers/catalogue` | Manifest metadata and read port |
| `@bernouy/ulvia-providers/compatibility` | Descriptive manifest comparison |
| `@bernouy/ulvia-providers/installations` | Execution models, parsing, consistency checks, readiness and read port |
| `@bernouy/ulvia-providers/selections` | Selection models, graph validation, grants and read port |
| `@bernouy/repository/providers/catalogue` | Publication, ownership, lookup and yank metadata; memory adapter |
| `@bernouy/repository/providers/installations` | Preparation/approval lifecycle and mutation store |
| `@bernouy/repository/providers/selections` | Selection replacement, dependency capture and reviewed upgrades |
| `@bernouy/repository/providers/management` | Administrative connection and activation workflows |
| `@bernouy/repository/providers/sources` | Exact Repository and custom-manifest import |
| `@bernouy/repository/providers/http` | Bounded Provider repository HTTP client |
| `@bernouy/repository/providers/mongo` | Persistent manifest, installation and selection adapters |

`parse*` functions validate structure and return independent, deeply frozen
snapshots. `validateProviderInstallation` and `validateProviderRuntimeReport`
add consistency checks against a **trusted admitted manifest** supplied by the
caller. They do not authenticate a publisher, discover a manifest, record an
administrator's approval, or send a request.

## Three different records

- **Installation:** the CMS's approved link to an endpoint and remote business
  account. It contains an exact manifest approval, non-secret configuration, and
  secret references. Its administrative status is not connection health.
- **Runtime report:** the provider's observation of available exact releases
  for the authenticated account. It may report only a subset of approved
  implementations. It cannot add permissions or select releases for the site.
- **Contract selection:** the site's intended exact concrete contract release
  and installation. The planner/store permits only one selection for an entire
  specialization lineage and validates the complete dependency graph without
  choosing versions for the site. A requirement or invocation targeting an
  ancestor resolves through that concrete selection.

One provider may serve several exact releases simultaneously. Several CMS sites
may also connect to the same remote account and thus share its business data;
local installations and credentials remain independent.

Contracts reject capability `requires`. Global manifest requirements and
per-implementation `requires` describe the Provider's machine authority and
dependencies for its selected implementations. For example, the generic Emailer contract does not need
Secrets, while the official SMTP Emailer implementation declares Secrets as an
implementation dependency. A manifest claims the concrete specialization only;
its inherited interfaces are derived from the admitted lineage.

## Manifest discovery and connection V1

A provider manifest may expose optional `website`, `setup`, `documentation` and
`support` links. They help an administrator create an account or obtain a token;
they do not authorize an API endpoint. A manifest can be imported from a
configured repository or supplied directly as strict JSON. Direct imports still
resolve every exact implemented contract from configured repositories before
the manifest is admitted.

The connection flow then asks for an allowed API origin and a dedicated token.
Host orchestration probes the runtime report, prepares the installation, and
stores the token in a secret store only after explicit approval. Persisted
installation state contains only its secret reference. Authentication uses
Bearer, not a collection of interchangeable connection protocols. The report
probe sends that durable Bearer directly. Live capability invocation is owned
by `cms-gateway`, which uses the same secret to sign a bounded, short-lived
Bearer granting one exact contract capability instead of forwarding authority
headers or the durable credential. The runtime report supplies the provider-owned
opaque instance audience; live tokens bind that audience and the selected exact
contract version.

The chosen origin belongs to installation state. A provider manifest does not
classify a provider as local or remote. Optional `dataPolicy.residency` values
are provider-wide data location claims; they do not describe how one CMS reaches
one installation. Production transport accepts HTTPS endpoints and literal
loopback HTTP for development, then applies pinned address, redirect, timeout and
response-size controls.

After approval, a separate provider-to-CMS token may be bootstrapped when
gateway callbacks are needed. Its presence alone grants no access. Manifest
`credentialSlots` remain declarative; this slice does not implement slot
binding or additional connection authentication schemes.

See the [connection protocol and executable fixtures](../../../../platform/sources/fixtures/execution/protocol-v1/connection/README.md)
for wire shapes, intended sequencing, and remaining transport obligations.

## Implemented workflows and remaining runtime work

Catalogue publication, manifest comparison, explicit preparation/approval,
modification, disable/enable/revoke, report observation, full-site planning and
memory/Mongo storage are implemented. The production runtime adds repository
imports, a bounded runtime-report probe and secret-store persistence. The
Installations feature exposes preview/approval and connection lifecycle capabilities;
no administration Page collection is bundled. See
[provider workflows](workflows.md) for lifecycle sequencing, optimistic
revisions and deliberate V1 policies.

The host must authorize actions and provide coherent dependency snapshots.
`enabled` is administrative intent; a report’s `ready` state describes the exact
observed releases without certifying provider behavior. Each invocation validates
its inputs, outputs, declared errors, bindings and access rules. See
the [package overview](../../README.md) for the shared layout and public entry
points.
