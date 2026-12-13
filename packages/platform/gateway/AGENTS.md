# @bernouy/cms-gateway

This Platform package implements provider-neutral capability invocation. It consumes
contract and Provider read ports from Platform, plus site-owned selections; it does not
publish releases or choose providers.

## Layout

- `src/invocation/` owns route resolution, authorization, response validation,
  HTTP handlers, and transport implementations.
- `src/access/` owns durable administrative grants selected by the runtime.
- `src/identity/` owns provider-wide authority aliases, their contracts, and
  memory, Mongo, and request-scoped implementations.
- `src/exports/` is the public facade. The package root exposes invocation;
  optional HTTP and identity APIs use their named subpaths.

- Keep untrusted request parsing, authenticated actor creation, and secret
  resolution in explicit host or adapter boundaries. Never accept a provider's
  identity or permission claims as CMS authority.
- Resolve one exact selected contract release and approved installation before
  invoking a capability. Recheck administrative status and fresh observations
  at call time.
- Execute only binding plans admitted by `@bernouy/ulvia-sources`; do not
  interpret raw author binding documents in runtime code.
- Reuse the CMS authority-alias store for one user alias per provider ID,
  independent of sites and installations. Keep CMS subject IDs out of provider
  requests. Installation revocation must not delete provider-wide aliases.
- Deny execution paths without complete validation or authorization. In
  particular, keyed commands need durable idempotency before activation.
- Treat the contract capability access and the trusted actor as the complete
  browser-call authorization inputs. Do not infer authority from a Page,
  `Referer`, caller-supplied origin or runtime execution pin.
- Keep the gateway independent of file, image, MIME, namespace, visibility,
  signature and representation semantics. Binary response headers come from the provider.
- Runtime adapters select HTTP, persistence, DNS policy, secret storage and
  worker implementations. Keep optional adapters in explicit domain subpaths.
  Node Provider clients and account-bound ProviderConnections accept a network
  factory. Preserve fresh credential resolution and ordinary admitted HTTP
  validation; transport injection never grants identity or capability authority.
- Core invocation validates domain inputs/outcomes, access and audit without
  requiring HTTP bindings or statuses. HTTP routing and wire validation belong
  in the HTTP adapter; protocol adapters pass the selected binding ID/protocol
  so the exact selected release can enforce exposure before dispatch.

Use `cms-gateway/...` aliases inside this package and declared
`@bernouy/cms-gateway/...` exports outside it.

Native Source routing uses `./source`. Its HTTP transport is `./source/http`;
the optional DNS-pinned Node client is `./source/node`. These paths consume native
Source pins, installations and invocation claims without a Provider manifest.
The host must supply an authorization broker that rechecks current tenant, actor,
selection and approval authority after DNS, then issues an exact native lease.
Transport injection and a matching lease envelope alone do not authenticate a user
or grant capability access. Recipients must verify the signature and current
approval independently. Normal aggregate runtime wiring still uses the predecessor
invocation path until the explicit host cutover.
Delegated native invocation origins retain the concrete Source, installation and
credential fingerprint plus the exact requested root API pin and root capability
ID. Machine actor identity keeps its separate three-field shape. Capture this
root witness from the CMS delegation record, never caller JSON; retain it in
signed claims, command audit and queued intent after dropping the onward bearer.
Missing witness fields refuse without defaults. Provenance is not a delegation
ticket or a fresh grant: receivers/workers must still check current root/target
policy, browser membership and origin authority before executing trusted intent.
`SourceCapabilityGateway.assertCapabilityAuthority` inspects an exact current
target and actor without input/receipt framing, identity creation, audit or
dispatch. It accepts only the closed authority DTO and returns no execution permit.
Normal `invoke`/`assertAuthorized` retain their full framing and opaque-ticket
requirements. `SourceDelegationAuthority.assertReceiverAuthority` separately
checks a host-verified receiver's durable root witness against current root/target
selections, denials, policy, membership and origin credential. It never revives or
consumes a transient ledger entry. Bind these methods behind a verified SDK target,
never to unauthenticated caller JSON or as a replacement for live delegation.
`./source/audit/mongo` supplies the native append-only command journal. Bind a
trusted CMS/site at construction; append only bounded current-format metadata,
never business input/output or bearer credentials. Invalid or foreign records
must refuse before Mongo IO. Preserve concrete, requested and declaring Source
pins and authenticated caller provenance. Use majority/journal acknowledged
writes and propagate failures: a missing start prevents dispatch, while a failed
terminal append leaves the dispatched command's outcome unknown. Duplicate event
IDs refuse without rewriting history. This private adapter exposes no read or
administration endpoint and does not itself authenticate a caller.
`./source/schema/mongo` binds dynamic-schema version seals to one trusted CMS/site.
The caller must validate the descriptor and current actor/target authority before
and after sealing; the adapter is neither a schema parser nor an authentication
endpoint. Capture only resource/version/checksum and bounded target metadata.
Identity includes authority, installation, declaring Source and resolver, excluding
release/build, credentials and actor revisions. Retain the immutable v1 hash labels
for existing seals without adding historical readers. Duplicate validation projects
only an exact scalar checksum; missing, malformed or conflicting records refuse
without repair. Never hydrate whole schema documents or unrelated database fields.
`./source/credentials` defines private scoped key metadata and fingerprints;
`./source/credentials/mongo` supplies the encrypted global key index. Bind keys
to CMS/site/Source/installation, direction and immutable secret reference. Initialize
unique selector/fingerprint indexes before creation. Never reuse a secret across
identities/directions or reactivate a revoked reference; use a new reviewed reference.
Decrypt only bounded projected envelopes under identity-specific crypto scopes and
fence metadata again after decryption. Preserve terminal tombstones without payloads.
Missing DEKs and malformed/corrupt state refuse without repair. No read initializes
credentials or keys. Active selector metadata contains no secret and is not a bearer
proof: hosts must verify the actual token/signature, current installation reference,
realm activity and grants, then repeat applicable current-authority fences. Never
derive actor/tenant authority from an unverified key selector or request headers.
This store exposes no public endpoint or pairing workflow and has no legacy reader.
`SourceCredentialAuthenticator` in `./source/credentials` proves native forward
signatures before opening a realm, then binds the exact active installation,
approval, account, audience and immutable credential reference. Return bearer
proof derives a Source actor from current approved state, never a browser role or
caller-supplied Source pin. Capture ports/data and fence keys, installation revisions
and realm activity across awaits; expired or future authority refuses. Reports use
separate possession proof and may precede approval; this grants only inspection of
the code-owned runtime/account report, never business invocation or Core authority.
Authentication snapshots are not dispatch grants or distributed transactions.
Recipients and Gateway dispatch/worker paths still need fresh capability, actor,
Source-origin and realm checks at their established execution fences.
`createSourceHttpHandler` in `./source/http` is the native inbound binding adapter.
Bind its CMS/site and supply host authentication plus a native route resolver and
invoker. Null authentication refuses; even anonymous authority is explicit. Capture
host identity before route IO, never derive it from request headers. Authenticate
Source return callers against current scoped reverse credentials; exact requested
version/digest headers express expectations only. Require Source identity for a
delegation ticket and preauthorize before reading input, then use ordinary fresh
invocation fences after reading. Keep the default 15-second JSON read deadline,
strict bounded JSON and binary framing, lock release and bounded cancellation.
Binary response/session metadata uses the shared serializer; Edge still owns cookie
application and stripping private session effects from browser-facing responses.
`./source/connections` exposes private Source return-channel state, not browser
clients or an authentication endpoint. Bind a code-owned Source pin, CMS/site,
remote account/runtime and an explicitly encrypted CAS store. Only an authenticated,
reviewed host pairing workflow may configure or revoke a channel. Opaque installation
IDs alone are never storage keys. Generations advance monotonically; revoked
tombstones retain no token and cannot reactivate. Release changes require explicit
higher-generation review under the stable scoped key. No predecessor reader exists.
The optional `./source/connections/mongo` adapter uses scoped envelope encryption,
bounded projected metadata/body reads and mandatory current-format records. Missing
DEKs or malformed records must fail, including stale absent-CAS attempts; never
recreate a key over an existing encrypted record. Current CMS grants and credential
authentication remain the host's responsibility, independent from this private store.

`createSourceGatewayClient` in `./source/node` binds a verified target API and a
scoped return connection. Resolve exact ancestors once, without Provider projections.
Require explicit `source` or `delegated` call intent; never downgrade an expired
delegation to machine authority. Capture input/key/metadata before credential IO.
Read the current channel before DNS and again after DNS; changed origin, generation,
credentials or revocation refuse before dispatch. Pin the checked address, retain
Host/SNI, reject redirects and path normalization outside the exact Source route.
Exact requested Source version/digest headers express expectations only; the Gateway
authenticates the reverse credential and applies current grants/dependencies.
Never retry automatically. Keep declared business errors separate from Gateway
failures, and retain the server's request ID. A dispatched command without a valid
outcome remains unknown. Bound JSON, binary streams, deadlines and cancellation.
Dynamic schema fields receive structural client checks; the Gateway still owns
materialization, seals and complete validation. No Source report or pairing endpoint
is mounted merely by constructing this client.

`SourceCapabilityGateway` is the native protocol-neutral invoker. Bind one CMS/site
scope and mandatory current host grants. Source machine actors additionally require
their exact selected installation/pin and a compatible declared dependency. Every
transport must run `authorizeDispatch` after asynchronous preparation and consume
`onDispatch` once immediately before sending. The Node Source adapter does this
after DNS and credential preparation, then checks the signed lease again.
Keep CMS identities out of all Source claims, including public user calls. Resolve
the stable authority alias before a command's durable started marker. A dispatched
command without a validated/journaled outcome remains unknown with its request ID.
Native browser delegation requires an explicitly supplied `./source/delegation`
authority and ledger. Without it, tickets refuse. Restore browser identity only
from that authority and preserve the authenticated Source origin separately. Child
calls receive origin/root-request provenance and a root-bounded lease, with no onward
ticket. All nested schema calls use fresh proofs under the original Source caller,
their own policy/grants and input quota. Close root leases on every exit; binary
results retain the root through EOF/error/cancellation with bounded cleanup and expiry
fallback. Claim construction projects only ticket/expiry from a local lease closure.

Native dynamic schema resolvers use ordinary authorization, exact installation and
declaring Source pins, a bounded nested call graph and mandatory host seals. Seal
keys retain tenant, stable authority, installation, declaring Source, resolver and
resource/version; release/build/credential changes and actor revisions must not reset
them. Native SDK seals use their installation directly, without fabricating a reverse
connection. Predecessor private seal scope and durable identity formats stay separate
until their explicit migration. No normal runtime host cutover is implied by these APIs.
`SourceInvocationVerifier.checkRecordedClaims`/`checkRecorded` serve trusted
persisted operation intent only. They retain exact code/scope/binding/approval
validation and reject future issuance, while ignoring transport expiry. They do
not authenticate wire requests or grant worker authority. Live token verification,
`checkClaims` and `check` retain expiry checks. Hosts must freshly authorize recovered
actors/origins; strip ephemeral onward delegation bearers before persistence.

All HTTP paths share bounded response decoding and Node streaming. Borrowed readers
must release their locks on EOF, refusal and cancellation; an untrusted cancellation
hook cannot hold an invocation open. Stop partial uploads on early responses and
keep their sockets out of the reusable pool. Preserve the peer's response body.

Native resources are synchronous binary query outputs with `resource: true`.
They opt into signed actor context, preserve streams and use a closed resource
metadata envelope. Protocol-neutral invocation observations must never include
input/output payloads or change authorization, command audit or stream outcomes.

Platform imports only Platform and Foundation. Business capability implementations,
catalogue publication, installation approval and selection mutation remain in features.
Integration tests that compose Repository stores live in `tests/integration/gateway/`.

- `./provider/responses` exposes adapter-light typed Provider response envelopes.
  Generic output types do not alter wire behavior or session authority. Session
  effects remain outside public JSON and browser cookie application belongs to Edge.

- The Provider HTTP receiver records its selected admitted binding ID in
  `context.invocation.bindingId`. This is host-owned evidence, never a caller header
  or application request-context claim. Durable hosts may retain it when dropping
  the live Request; operation workers must refuse missing or mismatched evidence.

- Typed JSON responses may carry a closed `representation: {contentLanguage}`
  envelope through `capabilityResponse`'s third argument. Snapshot one bounded
  canonical language tag, validate the body through the selected release, then
  set Content-Language. This metadata cannot set arbitrary headers or session
  effects; binary responses keep their own representation transport.
