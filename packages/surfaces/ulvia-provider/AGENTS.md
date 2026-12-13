# @bernouy/ulvia-provider

Provider-facing Ulvia Provider surface. It exposes the official `ulvia/cms.*`
contracts and explicitly enabled `ulvia/repository` capabilities through their declared HTTP bindings and publishes the runtime report
used by the CMS gateway.

The surface owns HTTP authentication, binding dispatch, response mapping and
the cross-domain adapters from official contract capabilities to feature-owned
operations. It does not own persistence, environment configuration, listeners,
provider selection or domain stores.
Runtimes inject resolved views of admitted contract releases, an instance runtime report and the
feature ports used by those adapters.

Instance lifecycle and provisioning belong to `@bernouy/hosting/instances`.
The operator transport only validates requests and calls that feature; it must
not own the lifecycle, transition leases or instance-domain business logic.
It supplies explicit internal operator creation provenance after authentication;
reject caller-supplied provenance. Return HTTP 202 for a pending creation and
201 only for a ready instance.

Keep domain operations in their owning features. A capability adapter may
coordinate several feature ports, project the official wire response and map
domain failures, but it must not import a runtime or select a persistence
adapter.

Keep the surface independent from the site Edge implementation. Every
cross-process operation must use an admitted contract capability: do not add a
private Edge protocol, browser bypass, or second implementation of domain
behavior.

- SDK-migrated features own feature metadata, capability IDs, access, behavior and
  bindings through their `./feature` export. Import these definitions instead of
  redeclaring their API in the Provider. Emailer/SMTP, Secrets, Files, Observability, Access, Content, Authoring, Repository and Installations capabilities own their default
  `execute`; select the complete feature with `implementFeature`, retain manifest
  requirements and supply official localized failure presentation.
  Retain
  injected dependencies, exact invocation scope and durable execution policies.
- Import complete feature definitions (`emailerFeature`, `smtpEmailerFeature`),
  select implementations and generate manifest claims. Do not select a partial
  capability list while announcing the same contract.

- `src/capabilities/features/inventory.ts` is the single SDK implementation/template inventory.
  Native descriptions and code bindings live in `features/sources/`; the retained
  host compiler lives in `features/compatibility/compile.ts`. Official Source
  publication and bootstrap runtime artifacts compile natively. Preserve exact
  published Source bytes while changing their assembly path.
  `compileOfficialFeatures` is build-only. Bootstrap emits the runtime artifact at
  `dist/generated/runtime.json`; it is ignored by Git and must be generated before
  typechecking or bundling. Do not edit it by hand. Historical admitted releases
  remain versioned at `src/capabilities/features/compatibility/retained.json`.
  `loadOfficialFeatures` verifies and attaches that shipped metadata once per process.
  Runtime mounting must not import the build entry or require authored docs/fixtures.
  Add a migrated feature to the inventory, without a family-specific registrar.
- `./sources` exposes `loadOfficialSourceInventory` and `createOfficialSource`.
  Verify the shipped native inventory once without authored IO or Zod compilation.
  Mount only one exact supported Source pin and only its injected service factories.
  Capture host authority/options and adapter methods before asynchronous loading.
  Preserve the cluster-log CMS exclusion and official error presentation. This
  inventory/mount functions choose no database, environment, listeners, report
  data or pairing.
  `prepareOfficialSourceServices` assembles injected business adapters without
  mounting an aggregate receiver. `createSourceOperationAdapter` registers native
  recorded-intent workers separately from aggregate workers; never fall back to
  an aggregate handler for native queue context. Durable keys and principal checks
  remain shared and unchanged. Remaining aggregate service-port types do not prove
  that every cross-Source caller has already been converted.
  The normal aggregate host temporarily projects only after validating the complete
  native inventory; that adapter does not constitute a cluster cutover.
- `./sources` also exposes `createSourceHostResource` and `createSourceHostHandler`.
  Prepare an already mounted native SDK runtime with one explicit receiver scope
  and a trusted report port. Capture these ports once, without catalogue IO,
  admission hashes, authored compilation or service construction. Accept only
  prepared resources returned by the host's authenticated lease callbacks.
  Serve `SOURCE_RUNTIME_REPORT_PATH` from Sources/runtime with GET/HEAD and no
  query selectors. Validate the code-owned Source pin, runtime/account and build
  policy; reports never grant approval or attest executable code. Bind invocation
  and report authentication separately. The SDK independently verifies native
  claims and current authority; request headers never choose trusted CMS identity.
  Preserve response leases through EOF/error and release them once on cancellation,
  abort or failure, including late authentication/response completion. This surface
  starts no listener and implements no pairing or private domain RPC. Aggregate
  predecessor transport is isolated under `transport/aggregate/` during cutover.
- `registerOfficialFeatures` receives exact approved implementation pins from the
  runtime installation plan. Reject every unknown or reserved-template claim, and any
  selected SDK family with an unsupported version/digest or missing service. Do not
  silently skip a claimed feature because its runtime service is unavailable.

- Secrets owns namespace credential checks, permission rules and error classification.
  Its keyed create/rotate capabilities reauthorize before durable receipt access.
  Keep official error localization and Provider HTTP authorization in the surface;
  keep namespaced store construction, adapters and durable receipts in runtimes.

- Provider control definitions live in `capabilities/features/provider/`. Connections
  owns its signed-connection actor guard and receives an injected structural
  return-channel port. Mount it through the shared inventory, never a separate
  registrar. `provider.cms-instances` is a published template without an execution
  claim; reject selected template pins before service projection or registry writes.
  Do not expose private instance lifecycle/storage records through that template.

- `ulvia/repository` is selected from the shared SDK inventory only for explicit
  instances selecting Registry. Inject its typed domain facade and the host's
  account-alias resolver; public reads do not resolve accounts. Namespace/source/
  publication ownership remains domain-owned. Never add a second registry registrar
  or convert unknown return values into DTOs with casts. Preserve bounded public
  publication evolution details while keeping unexpected storage failures private.

- `createProviderOperationAdapter` connects SDK default workers to the existing
  host-owned ProviderOperationExecutor. Registration comes from the same selected
  SDK inventory; never maintain another operation-capability list. Retain durable
  receipts, leases, instance retention, recovery and shutdown draining. Exact-version
  declared errors may be supplied by an explicit registration reader.
- Queue deduplication checks input and stable caller identity before returning an
  existing operation. Native machine/delegated identity includes its originating
  Source ID and scoped installation; release and credential rotation do not change
  that principal. Reject mismatched native/context scope before receipt IO. Keep
  existing operation keys and browser ownership; ambiguous predecessor machine
  provenance requires an explicit migration decision and must not silently replay.
  The context snapshot retains verified native intent and receiver-selected binding
  evidence, while dropping both native and private onward delegation leases.

- `ulvia/cms.installations` is mounted only from the SDK inventory; its durable
  workers are derived from the selected definition. Never restore family registrars
  or unselected routes. Inject collections/upgrades, gateway/admin, documentation,
  discovery and operation-read ports before mounting. `createInstallationOperationQueries`
  projects bounded host records and localizes persisted errors without exposing
  technical causes. Typed JSON representation metadata preserves Content-Language;
  it grants no session authority and cannot bypass admitted output validation.
- Provider metadata in `exports/provider/definition.json` has no implementation claims.
  `compileOfficialManifest` consumes all exact claims/dependencies from the same SDK
  inventory used for runtime artifacts and mounting.

- Installations 1.1 adds native initialization; its default worker uses the same SDK queue.
  Resolve verified aliases and current administrator grants before receipt access and
  again in recovered workers. Inject the structural initialization service; never
  restore the old registrar. Upgrade-operation queries retain their declared DTO's
  capability-ID set; initialization progress uses one scoped metadata-only latest read.

- Repository address changes are synchronous natural commands with a single CAS.
  Registry creation awaits the host's durable instance transition; do not queue a
  second SDK operation or add a parallel pending-choice record. Project creation
  status from that transition and keep recovery authority checks in its owner.

- `ulvia/cms.hosting` is feature-owned at `@bernouy/hosting/feature`. Project its
  injected authority, instance and domain services from the inventory. Every
  capability requires signed user authority from persisted Control and a fresh
  local administrator grant. Raw Edge control credentials, system actors and
  collection delegations cannot invoke hosting administration. Never add an
  `operator` access level or return private provisioning credentials in its DTOs.

- The official namespace allowlist includes the exact host-level
  `ulvia/provider.routing` contract. Mount it from the inventory in an isolated
  technical account, never as an ordinary CMS selection. Inject machine
  authentication; caller headers cannot select its instance or service identity.
- Retain the borrowed instance runtime through streamed response completion or
  cancellation using Foundation's generic response-resource lease helper.

- `ulvia/cluster.logs` is operator-only. Never register or advertise it in a CMS
  instance runtime, including Control. Its isolated runtime requires the fixed
  cluster scope; only the operator transport may construct that authority after
  credential verification. Do not expose it through tenant APIs or delegation.

- `mountPublicCapabilities` mounts only exact admitted static public GET queries
  in an injected technical runtime. Strip caller transport/identity headers and
  construct anonymous scope on the server. Do not make signed CMS or routing
  capabilities public. TLS permission uses the SDK binding, validation and
  declared errors; it is not an unadmitted Caddy-specific API.
