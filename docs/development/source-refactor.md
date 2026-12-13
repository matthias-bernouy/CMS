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
| 4 | Source-native SDK and execution without mandatory projections | Native standalone plans/artifacts/receiver and generic Gateway validated; aggregate authoring/runtime conversion pending |
| 5 | Source-only public APIs and current storage | Native installation, selection, provisioning, cold opening and Edge ingress exercised. Retired management API removal and predecessor archive cleanup remain open. |
| 6 | Stable namespace/Source DNS and external origins | Existing implementation; review in final model |
| 7 | Explicit known-installation migration, including collection draft exports | Native offline cluster migration and cold opening exercised. Historical release bytes are retained for recovery. |
| 8 | Repository-first and cluster upgrade, crash/recovery and cold rollback | Pending new candidate |
| 9 | Runtime boundaries and cross-Source dependency audit | Native Content, Access messaging/facts, Events, Workflows, Forms, documentation and business identity ports wired; retained Event target migration has scoped recovery evidence; remaining business callers pending |
| 10 | Independent Content runtime, jobs and browser assets | Pending |
| 11 | mTLS and separate build/publication/deployment artifacts | Pending |
| 12 | Content-only deployment, restart/recovery and remaining runtimes | Pending |

Each executable gate requires focused tests and review. Final acceptance also
requires full verification and native upgrade/recovery journeys for the changed
candidate. Earlier integration evidence does not validate this new implementation.

## Retained Event recipient transition — 13 December 2026

- The known offline recipe binds actual aggregate recipient coordinates to the
  approved native Workflows Source, including exact API/Source digests and its
  stable runtime audience. It supports the official `events.receive` target only;
  unknown third-party recipients require their own explicit recipe. No generic
  reconstruction, normal-read alias or startup conversion is added.
- Whole-cluster preparation includes the business plan digest before generating
  credentials or modifying native installation state. The independent bounded
  intent is persisted before application; native metadata completion requires its
  completed proof. Both empty and populated event state receive explicit proof.
- The plan covers current subscriptions, retained membership history, unfinished
  membership intent, staged publication batches and handed-off outboxes. Atomic
  recipient CAS retains all subscription IDs/revisions, membership generations,
  receipt fingerprints, event/delivery identities and causal data. Exact before or
  after states resume; mismatched state refuses. Completed replay does not scan or
  overwrite later user subscriptions. Expired TTL records may disappear during a
  retained transition only after their recorded expiry.
- Indexed scans close their cursors and retain at most 50 headers. Each record has
  a size preflight before its bounded metadata projection; business payloads and
  filters are never transferred into the plan. Limits are 20,000 scanned rows,
  8,192 recipient locations, 4 MiB per physical record and 8 MiB per intent. Tests
  refuse a 5 MiB record after one header read with a reply below 1 KiB.
- The real stopped-host journey freezes a publication, interrupts after outbox
  handoff, retains a pending membership change, then crashes the native transition
  after two recipient writes. Whole-cluster application resumes it and normal
  startup settles membership and acknowledges the original delivery. The earlier
  membership snapshot retains one recipient; delivery/receipt fingerprints and
  causation stay unchanged. Native publication replay returns the original
  occurrence, completed migration preserves a later subscription revision, and
  ordinary reopening retains one consumer receipt.
- The scoped journey and refusal suite passes two tests with 40 assertions.
  Foreign recipients/instances, changed pins/snapshots, unsafe paths, stopped-writer
  loss and oversized records refuse without business mutation. All ten static
  checks pass. The five-site CLI/cluster, account, Event and ordinary-host
  regression suite passes 18 tests with 485 assertions across 14 files in 385
  seconds. Exact candidate images, native release
  upgrade/rollback/recovery, Source-only startup and remaining runtime boundaries
  remain separate gates; this is not production deployment acceptance.
- The 172-line physical record reader and 164-line recovery seed stay cohesive;
  splitting their fixed table projections or interrupted domain fixture would add
  indirection without separating an independent responsibility.

## Native Events runtime and Access facts — 13 December 2026

- The ordinary native host now composes Events with selected Source metadata and
  native schema/delivery invocation. The feature consumes exact native declaration
  owners instead of a resolved aggregate Contract. Selected API descriptions expose
  inherited events alongside capabilities, restricted to the requested ancestor;
  both alias expansions have an 8,192-entry graph bound. Warm metadata retains its
  two projected head reads and no installation/observation reads.
- Publication and subscription ownership bind the concrete Source pin as well as
  CMS/site and installation. Two Sources sharing the predecessor opaque installation
  ID cannot publish for each other. Reader scopes retain the Source namespace;
  admitted schema discovery remains separate from publishing another Source's facts.
  Parent-delivery lookup additionally binds the consumer Source and refuses malformed
  or exhausted ancestry before creating a new publication.
- Access background facts invoke Events through the code-bound native machine
  caller, preserving captured ancestry without fabricating an SDK/browser context.
  Events delivery and schema calls currently use the existing private Core service
  roles with fresh native target/grant checks. They are not yet independently
  deployed Events process credentials or a completed cross-Source dependency audit.
- Domain store fences, receipt framing, payload separation, immutable recipient
  snapshots and worker policy are shared by the aggregate intermediate composition
  and the native composition. No normal startup conversion is performed. Retained
  aggregate subscription/history/pending-membership/fanout/outbox transport targets
  still require the explicit reviewed offline recipe before upgrade acceptance.
  A mismatched target refuses delivery rather than silently selecting a new recipient.
- The actual Mongo/HTTP host journey removes the aggregate selection record after
  composition, resolves an Access declaration through Workflows, creates a native
  subscription, publishes and replays one occurrence, refuses changed content and
  foreign namespace ownership, then receives the native acknowledgement from a
  previously active, now suspended Workflows consumer. It proves receipt handling
  without claiming that the remaining Workflow execution ports have been converted.
  A real anonymous Access signup also commits its account fact, publishes it over
  native HTTP, retains its exact Events receipt and removes the acknowledged intent.
- Current scoped evidence: the prior Event/ordinary-host suite passed 19 tests with
  275 assertions; native metadata/caller/ownership controls passed 69 tests with 389
  assertions; the native publication/delivery journey passed one test with 14
  assertions. The final Source-native Event/host/ancestry suite passes 25 tests and
  273 assertions; 70 subsequent metadata/caller/parent controls pass with 400
  assertions. Source event fixtures no longer admit Contract publications. All ten
  static checks and frozen offline dependencies pass. These suites overlap and do
  not replace full verification or exact-image upgrade proof.
- Parent lookup now uses a supported bounded Mongo projection instead of nested
  `$elemMatch` projection. It performs one scoped indexed lookup, validates the
  complete consumer owner and at most 31 prior hashes, and transfers at most 8 KiB
  of projected metadata. Real Mongo tests leave an unrelated 8 MiB payload in the
  database and observe replies below 2 KiB; oversized metadata is suppressed and
  refused. Aggregation comparisons preserve opaque values as literals.
- The 174-line native authority remains cohesive around its single authorization
  port. The large ordinary host and retained aggregate authority remain intermediate
  assembly responsibilities, pending the Source-only startup cutover.

## Native Access messaging and association migration — 13 December 2026

- Access now reads Templates and invokes Emailer through the native Gateway when
  native selections are installed. The private background caller binds an exact
  code pin, CMS/site, authority, account, endpoint and logical runtime. It checks
  the current originating installation and return-key metadata before invoking
  the generic Gateway, which independently enforces dependencies and grants.
  Background machine intent never acquires browser delegation. Request data and
  metadata are captured before authority IO; active tracing is retained without
  borrowing the parent actor.
- Account email associations retain their private v1 target-hash framing, IDs and
  exact template publication versions. The known offline recipe explicitly changes
  the recipient runtime from the aggregate audience to the stable Templates Source
  audience and increments the configuration revision once. It refuses unknown
  service associations rather than silently reassociating them.
- Account transition intent is immutable, bounded, scoped and separate from normal
  reads. The whole-cluster reviewed fingerprint includes its digest before any
  application. Metadata completion requires completed account transition proof.
  A crash after the business write resumes from the exact stored outcome; completed
  replay never overwrites later user changes. Missing account configuration is not
  created by this recipe. The ordinary startup path performs no migration/backfill.
- Both the business configuration and transition records have bounded projected
  preflights before payload transfer, with primary/majority reads and journaled
  writes. One fixed business record is read with two indexed lookups; a retained
  transition is also read with two bounded lookups. Planning creates no records or
  credentials. Corrupt, oversized, foreign and concurrently changed associations
  refuse without changing business state.
- The real ordinary-host journey verifies migrated associations, two actual
  Templates version reads during Access configuration validation, anonymous signup,
  native inherited Emailer dispatch, durable SMTP-disabled replay, return-key
  revocation before another receipt claim, and configuration persistence after
  reopening. Receipt error outcomes retain codes/statuses only, with no email body
  or message payload. Official Source runtime presentation reconstructs localized
  errors after every freshly authorized receipt replay. The native receivers also
  receive the ordinary scoped logger, including the Source ID.
- Validation: 29 migration/caller/Content regressions passed with 384 assertions;
  69 Source SDK/surface/caller controls passed with 469 assertions; 35 existing
  template/receipt/operation controls passed with 316 assertions. The subsequent
  ordinary-host/account/queue suite passed 15 tests with 199 assertions, including
  actual Mongo queue recovery. Nine focused trace/replay controls passed with 36
  assertions. These suites overlap and are not an aggregate acceptance count.
- The local SMTP-enabled configuration hint remains a composition port until
  independent Emailer runtime extraction; remote refusal handling still uses the
  actual admitted API. Account event publication and the remaining Event/Workflow/
  Forms paths still require native wiring. Ordinary aggregate startup and fresh
  provisioning remain separate pending gates.
- A broad verification run passed 5,415 tests in its first stage and 277 Mongo
  tests later. Its source-archive check raced with edits and passed its two tests
  on focused rerun after the checkout stabilized. Verification then stopped at two retained
  metadata performance fixtures publishing retired resource kinds. Convert their
  actual catalogue/Installations journeys; changing kind literals is insufficient.
  This run did not reach new candidate-image, browser stack or TLS acceptance and
  is not a successful full verification or native upgrade proof.

## Native Content downstream calls — 13 December 2026

- The ordinary native Content receiver now uses native selected API metadata for
  Page and SVG validation, the native Gateway for public delivery, and the same
  actual business persistence with its site write fence. Collection v1 fields
  remain immutable; their private `contractId` labels do not imply aggregate
  catalogue or transport access. Selected metadata preserves exact ancestor owners
  and works without a ready runtime. It is not a dispatch route or execution grant.
- A private, code-bound scoped caller accepts only an already verified SDK context.
  It snapshots claims, input and request metadata before asynchronous IO, rechecks
  the current originating installation and active scoped return-key identity, then
  invokes the generic native Gateway. Explicit machine and delegated intent remain
  distinct. A missing or expired delegation never falls back to machine authority;
  expiry is checked again after credential metadata IO. This is a trusted in-process
  composition port, not authentication for caller-supplied JSON or external Sources.
- Content obtains Page capability descriptions by its declared machine dependency
  on Installations. SVGs and indexing queries use browser delegation; public/signed
  capture file URLs keep explicit anonymous, data-specific Files authorization.
  Operator-owned maintenance preparation uses native bindings and anonymous public
  resources only. Generic HTTP binding decoding is shared with native ingress;
  no fabricated contract or Provider release is admitted for these paths.
- A real Mongo/ordinary-HTTP journey removes the predecessor selection document,
  creates and publishes a Page with a valid exhaustive query, and renders it. It
  asserts one actual Content-to-Installations HTTP description call on the first
  render and none on a warm render. An unavailable Source refuses Page creation
  without adding business records. Aggregate startup remains separately required
  by this intermediate checkpoint; the fixture restores its own removed document.
- This journey exposed a millisecond delegation deadline extending past its
  second-resolution wire envelope. Transport now shortens the advertised onward
  lease to the wire deadline. Native HTTP binary responses preserve public caching
  only for anonymous, nonsensitive public queries without an Authorization header
  or actor credential. Sensitive/authenticated responses stay private. Rejected SVG
  headers or oversized bodies cancel and release their streams without waiting for
  potentially stalled remote cleanup.
- Native metadata reads cost two projected selection-head reads on a warm lookup,
  with no installation/observation reads or Source reload. The descriptor cache
  includes the full native head revision and digest, retaining its existing
  entry/byte/pending-load limits. This does not reduce execution authority fences
  or establish a production latency budget.
- Rendered pages and inline SVGs use separate cache objects for each full native
  selection head. Retain at most four heads, with 256 entries and 16 MiB of raw,
  gzip and Brotli bytes per head; late fills remain confined to their original
  head. Tests cover entry/byte eviction, failed-load retries, coalescing, late fills
  and live selection changes. Pending generation lifetimes remain subject to the
  surrounding request/transport bounds, rather than a new independent cache quota.
- Focused native HTTP/Content regressions passed 88 tests with 557 assertions;
  the subsequent ordinary-host/cache/maintenance/refusal journey passed 35 tests
  with 173 assertions. These are scoped checkpoints, not the final exact-image
  upgrade or full-verification acceptance.
- Source-only startup/provisioning, other business clients, public Installations
  mutation DTOs, Edge ownership, independent runtimes and exact-image migration
  proof remain later gates. These changes do not authorize deployment.

## Ordinary instance native ingress and receivers — 13 December 2026

- The ordinary executable now opens the encrypted global Source credential index
  and mounts native invocation, runtime-report and return-Gateway ingress before
  aggregate dispatch. Protocol selection never supplies tenant authority. Verify a
  scoped key before loading an instance; native requests cannot fall through to an
  aggregate receiver after failed authentication. The SDK independently verifies
  the signature, current installation, exact code pin and current grants.
- Ordinary instance composition mounts the admitted local Source installations
  through `createOfficialSource`, reusing the actual business adapters and durable
  queue. Native worker registration is separate: identical aggregate coordinates
  cannot select an aggregate worker for native recorded intent. Missing native
  workers refuse. Queue keys, browser receipt identities and private v1 labels
  remain unchanged.
- The host scans pages of 100, refuses above 256 installations, and retains at most
  128 local receivers and 4 MiB of installation metadata. External endpoints and
  accounts never receive official service adapters. Local authority and the stable
  CMS/site/Source runtime identity must match. Revoked local installations are not
  mounted. Unsupported or ambiguous local code refuses.
- Native readiness comes from the mounted Source report handler, including its
  scoped credential and code/account/build checks. Periodic local observations use
  this same handler directly; the integration journey also reads it over actual
  HTTP. Neither path copies predecessor readiness. Reports renew every 25 seconds,
  without extending an idle composition's resource lease. Closing drains preparation
  and observation work before closing persistence. A failed report does not prevent
  the remaining receivers' observations from being attempted.
- Approved forward-key rotation with unchanged code/configuration requires no
  aggregate restart. Current installation and selection review remain mandatory;
  old key references cannot authenticate business calls using the new authority
  digest. Changing executable pins or configuration requires explicit runtime
  replacement. Key rotation and persisted Page reopening are exercised on the
  ordinary HTTP host, using real Access and Content services.
- The bounded primary/majority instance reader now belongs to runtime
  authentication and is also used by offline cluster preflight. Complete instance
  records remain bounded to 1 MiB. Live realm fences project only ID, status,
  revision and storage key, bounded to 4 KiB, and use the actual storage-key policy.
  Malformed headers refuse without repair. Tests cover weaker inherited Mongo
  concerns, eight-MiB unrelated fields and oversized relevant metadata.
- The build records a deterministic code-input digest covering package source,
  manifests, dependency lock, image recipe and shipped native metadata. Generated
  output and tests do not become inputs. This is observed build identity; the
  exact distribution receipt and image proof remain separate requirements.
- Controlled warm whole-host samples before the realm projection loaded 170,693
  bytes for anonymous Access resolution and 854,271 bytes for an administrator
  Content list. After projection they loaded 60,517 and 303,391 bytes respectively,
  about 65% less. Read counts remain 79 and 398, with zero Source catalogue loads
  or writes in quiet measurement windows. The profiler measures both databases and
  all host connections; bounded repeated query samples distinguish concurrent
  journal/observation flushes. High administrator read count remains an explicit
  limitation, not a latency or production performance acceptance claim.
- Validation: 381 affected tests passed with 3,162 assertions across 119 files,
  including actual Mongo/HTTP host mounting, live key rotation, Page reopening,
  native worker isolation and bounded primary metadata. Three startup controls
  also passed with the local worker IPC permissions they require. All ten static
  checks passed. The cohesive native host lifecycle remains 179 lines; the
  existing aggregate composition and executable remain large during this
  intermediate wiring and are still scheduled for removal/refactoring.
- This is an intermediate runtime checkpoint. Ordinary aggregate startup and fresh
  provisioning still exist, and several business service ports still invoke the
  aggregate Gateway. Native return ingress is mounted in Core; moving generic
  execution to Edge remains required. Public Installations APIs, internal callers,
  technical runtimes, predecessor archives and exact-image upgrade/recovery proof
  are still pending. This branch is not ready for deployment.

## Catalogue epoch migration review — 13 December 2026

- The offline predecessor compatibility review explicitly accounts for replacing
  catalogue kinds with `source`, renaming search filters/results to `sourceId` and
  `sourceIds`, and reducing the full category list from five entries to four.
  This comparison-only conversion is restricted to Repository, Installations and
  Authoring. It exposes no predecessor reader or public API alias.
- The recipe still checks surviving routes, declared retirements and all other
  schema constraints. Focused controls reject unknown catalogue kinds, additional
  required inputs and narrowed search filters. Failure diagnostics include at most
  eight incompatible schema paths.
- Eleven tests passed with 249 assertions, including real Mongo migration and
  reopening of five isolated demo states, known predecessor system recipes,
  selection-change refusal, missing ancestor refusal, workflow-use refusal,
  selected collection exports and immutable archive preservation. The runtime
  metadata control now verifies the actual native bootstrap artifact and its
  Source pins separately from the aggregate host's remaining private API witnesses.
- All ten static checks passed. The changes add no network or persistence operation;
  they run only during explicit offline migration planning, not live invocation.
- These fixtures still exercise the aggregate instance migration. Their preserved
  receipt-shaped business witnesses do not prove execution/replay of real durable
  command receipts through the future independent Source runtime. Native host
  cutover and the exact candidate's full cluster upgrade proof remain required.

## Native command audit persistence — 13 December 2026

- `@bernouy/cms-gateway/source/audit/mongo` supplies the native command journal.
  Construction captures one trusted CMS/site; append captures at most 16 KiB of
  closed current-format metadata before IO. Concrete, requested and declaring
  Source pins, actor revisions and delegated provenance remain distinct. Business
  input/output, bearer credentials, getters and unknown fields refuse.
- `cms_source_command_audit` is independent of the predecessor journal. Scoped
  event IDs are append-only and duplicate IDs never overwrite history. Each append
  is one majority/journal acknowledged insert, with no lookup or retry. A normal
  command performs two audit writes and zero audit reads; this is additional to
  the Gateway's existing route and live authority reads.
- Three real-Mongo controls passed with 34 assertions, including actual signed
  HTTP commands, adapter reopening, foreign/invalid appends with zero Mongo IO,
  independent CMS histories and actual Mongo write refusals. Failed start writes
  prevent effects; failed terminal writes retain `outcome_unknown`, its request ID
  and the attempted unknown-outcome record without replaying business execution.
- Gateway and affected HTTP/Mongo callers: 403 tests passed, zero failed, 3,395
  assertions across 106 files. All ten static checks passed. The cohesive 184-line
  integration test shares one isolated Mongo lifecycle for write budgets, isolation
  and refusal phases; it remains above the file-size guidance after review. The
  existing `infra/workspace.ts` orchestration remains cohesive at 203 lines.
- Full `verify` now explicitly opts the native Gateway Mongo journeys into its
  durable-adapter stage; ordinary default test skips no longer hide that evidence.
  This adapter is not yet composed by the aggregate production host. No public
  audit read/administration endpoint or new authentication authority is introduced.

## Native dynamic-schema persistence — 13 December 2026

- `@bernouy/cms-gateway/source/schema/mongo` binds seals to a trusted CMS/site.
  The shared immutable store now lives under generic protocol schema ownership.
  Native callers supply Source targets directly; neither catalogue projections nor
  synthetic schema descriptors are created. Resolver admission and fresh actor/
  target checks remain mandatory upstream, before and after the private seal port.
- Seal identity retains the exact v1 hash labels for CMS/site, authority,
  installation, declaring Source, resolver and resource/version. Release/build,
  approval/credential and actor revisions do not reset it. A frozen predecessor
  key is regression-tested. This preserves existing declaring-owner seals; it does
  not invent a migration for unknown external implementations or alias-only rows.
- Capture only bounded authority metadata plus resource/version/checksum before
  IO, without copying/hashing whole schemas or field labels in persistence. First
  sealing remains one identity hash and one acknowledged insert; duplicate checking
  remains an insert attempt plus one projected read, loading only its exact scalar
  71-byte checksum. Four-MiB unrelated fields and malformed checksums are not
  hydrated. Corrupt/missing/conflicting checksums refuse without repair.
- Review found and fixed an existing shared-store race: mutating the caller's
  descriptor digest during the insert await could change the duplicate comparison.
  Both native and aggregate callers now compare the captured digest. A real Mongo
  command hook reproduces the mutation and verifies conflict without replacing
  the existing record.
- Eight focused tests passed with 104 assertions. Actual signed HTTP exercises
  independent Gateway and SDK Mongo stores, recreated adapters, drift refusals
  and invalid inputs without extra business execution. Concurrent conflicting
  resolver replies admit exactly one digest; foreign/malformed scope performs
  zero Mongo operations. Separate authority/installations/owners/resolvers,
  resources/versions and CMS/sites retain independent seals.
- SDK/Gateway and affected event-persistence callers: 607 passed, zero failed,
  4,543 assertions across 167 files. All ten static checks passed. The cohesive
  163-line boundary fixture remains above the 150-line target after review, below
  the warning threshold. Native Mongo schema persistence is not yet composed by
  the aggregate production host; independent Source runtime cutover remains open.

## Native Source host transport — 13 December 2026

- The `./sources` surface exports `createSourceHostResource` and
  `createSourceHostHandler`. Prepare an already mounted native SDK runtime with
  captured receiver scope/report ports. Resource creation performs zero catalogue
  IO, admission hashes or service projection. Handler authentication ports are
  captured once; only prepared native resources can be returned through scoped
  host leases. The SDK still independently verifies signatures and current grants.
- `SOURCE_RUNTIME_REPORT_PATH` is `/.ulvia/source/runtime/v1/report`, with GET/HEAD,
  no query selectors, no-store responses and separate explicit host authentication.
  Reports must match the code-owned Source pin, runtime/account and build policy.
  Build metadata is an untrusted observation, never approval or code attestation.
  The existing binding grammar already forbids `.ulvia` path segments, including
  inherited APIs; no duplicate binding validator or metadata reload was added.
- Actual loopback HTTP serves native signed Content writes. Foreign signed tenant
  requests refuse before opening a runtime or reading installation authority;
  invalid business input retains its declared refusal. Report mismatches and
  unexpected private fields return private failures without exposing payloads.
  Callback/scope mutation, forged aggregate resources, HEAD and late abort cleanup
  are covered. No listener, database, environment or pairing workflow is selected.
- Foundation response retention previously awaited untrusted cancellation hooks,
  which could strand borrowed runtime leases. Cancellation/abort now initiate
  upstream cleanup and immediately release the local reader/resource exactly once.
  EOF/error behavior remains covered. Native host late responses are cancelled
  without awaiting their hooks. Shared Edge, aggregate host, hosted transport and
  Repository-fetch callers were reviewed and tested; no extra per-request network
  or storage operation is introduced.
- Affected Foundation/surface/hosting acceptance: 442 passed, 17 opt-in browser or
  Mongo journeys skipped, zero failed, 17,361 assertions across 169 files.
  Repository correlation/lifetime controls additionally passed three tests and
  14 assertions. Six focused stalled-cancellation/late-abort tests passed with
  32 assertions. All ten static checks passed. The existing aggregate transport
  moved under `transport/aggregate/` to keep that responsibility separate and
  directory fanout below the blocking limit; its cohesive 163-line host is retained.
- Normal production composition still mounts the aggregate host. Native scoped
  credential discovery, report probing, pairing, normal installation API/runtime
  cutover, independent processes/images and mTLS remain unfinished. These tests
  do not constitute the final candidate's native cluster upgrade proof.

## Scoped Source credential registry — 13 December 2026

- `./source/credentials` and optional `./source/credentials/mongo` supply private
  host key lifecycle and lookup. `cms_source_credentials` has strict native records
  keyed by CMS/site/Source/installation, direction and immutable secret reference.
  Forward selectors use the native HMAC key ID; return selectors use the native
  actor's SHA-256 token fingerprint. Selector hashes themselves are not bearer
  credentials. The key store grants no actor, installation or capability authority.
- Keys are encrypted with an identity-specific crypto scope; only metadata is
  indexed. Unique selector and fingerprint indexes are mandatory before creation,
  preventing reuse across scopes or directions, including after revocation.
  Revocation retains an immutable-reference tombstone without an encrypted value.
  Exact retries are idempotent; competing values and reactivation refuse.
- Active metadata lookup performs one bounded projected read without decryption.
  Material lookup performs header/body/final-header reads, with at most 4 KiB of
  encrypted plaintext and three bounded attempts when metadata changes. Four-MiB
  unrelated fields are not loaded. A revoke during decryption invalidates the
  material before return. Writes use majority/journal acknowledgement; reads use
  primary/majority semantics. DEK repository IO is separate from these counts.
- Nine real-Mongo controls passed with 120 assertions: concurrent creates and
  revokes, immutable references, directional/tenant/Source isolation, absent keys,
  stale clocks/revisions, mutable caller input, zero-IO invalid input, bounded
  reads, partial/oversized metadata, decimal counters, ciphertext damage and lost
  DEKs without key recreation or record repair. Source credential documents remain
  unchanged on refusal. Competing cross-identity inserts may allocate unused
  envelope-key metadata before the unique index refuses activation; no credential
  becomes active and no plaintext is stored outside its encrypted envelope.
- Gateway and native HTTP/Mongo callers: 418 passed, zero failed, 3,580 assertions
  across 111 files. All ten static checks passed. The cohesive 182-line store keeps lifecycle and selectors for
  one private indexed entity together; the 171-line boundary fixture remains
  below the warning threshold after review. The registry still needs composition
  into current installation-reference checks, host authentication and pairing;
  normal production continues using the aggregate host until that explicit cutover.

## Native scoped credential authentication — 13 December 2026

- `SourceCredentialAuthenticator` proves native forward signatures before reading
  installation/realm state. It then binds the exact CMS/site/Source/installation,
  approved release/digest, runtime audience, account, authority digest and current
  immutable credential reference. Invalid signatures and foreign signed scopes
  never open a runtime. Malformed persisted state propagates a private failure,
  without trying another protocol, credential or tenant.
- Return bearer proof derives only a Source actor from the currently approved
  Source pin and fingerprint. Forward/report secrets never become return authority
  or browser identity. Separate report possession proof can precede installation
  approval; it grants only the code-owned technical report. Revoking the forward
  key removes report access; disabling execution alone does not turn report
  metadata into a business grant.
- Captured ports/data and two bounded installation/key metadata fences detect
  observed approval, observation, reference, realm and credential changes across
  awaits. Clock skew/expiry are checked after IO. These are optimistic
  authentication snapshots, not distributed transactions or dispatch grants;
  Gateway, SDK and recovered-worker execution fences remain mandatory.
- Valid forward/return authentication performs one key lookup, one full
  installation read, two key metadata reads, two installation metadata reads and
  three realm activity checks, without catalogue IO. Current installation integrity
  adds one bounded body hash. With the existing native Mongo adapters, forward key
  IO is five credential queries and return key IO three; installation IO is four
  queries, plus host-owned realm/DEK IO. Technical report proof uses four credential
  queries and zero installation/realm reads. These extra fences are measured by
  operation counts; a mounted production latency budget remains future work.
- Actual encrypted Mongo keys authenticate native report and SDK HTTP execution.
  Foreign tenants, realm disable and independent forward/return revocations leave
  the one accepted business write unchanged. Focused controls cover expiry during
  IO, callbacks/data mutation, future clocks, malformed activity proofs and changes
  during delayed metadata checks. Scope-only proof never grants capability access.
- Gateway and affected native HTTP/Mongo callers: 432 passed, zero failed, 3,651
  assertions across 114 files. All ten static checks passed. The cohesive 167-line
  native HTTP fixture remains below the warning threshold after review. Normal
  aggregate composition, fresh production grant adapters, public installation API
  cutover and exact cluster upgrade/recovery acceptance remain unfinished.

## Native scoped Gateway composition — 13 December 2026

- The runtime's `runtime/gateway/native/sources/` composes actual Mongo Source
  catalogues, installations, selections, command audit, schema seals, delegation
  and existing authority-wide identity aliases. A supplied encrypted credential
  store and mandatory live realm callback complete the authority boundary. Opening
  this composition creates indexes, never keys, releases, approvals or selections.
  The local execution catalogue admits available descriptions; it is separate from
  remote Registry withdrawal state and does not discover remote artifacts on reads.
- Browser role/membership inspections use the selected Access Source through this
  native Gateway. Exact browser kind and any supplied authorization revision must
  still match. Source calls require current return-key fingerprints in addition to
  the generic Gateway's selected dependency, exact origin and capability denials.
  The HTTP return ingress accepts only scoped Source credentials, with no browser
  or predecessor credential fallback. Edge's browser authentication is separate.
- The post-DNS broker reads the exact scoped forward key, signs the prepared native
  claims without extending their deadline, then independently authenticates the
  resulting lease against current credential, realm and installation metadata.
  The transport retains its final actor/selection dispatch fence; the SDK verifies
  signature and current installation separately. These are optimistic checks,
  not a distributed transaction or a socket-time authority guarantee.
- Machine budgets use `cms_source_capability_usage`, full CMS/site/Source/
  installation identities and fixed one-minute windows: 120 calls/8 MiB per Source
  installation and 1,000 calls/16 MiB per CMS/site. Each accepted machine dispatch
  performs two indexed atomic updates with majority/journal acknowledgment and
  identifier-only results. Wire path bytes and body bytes count; an unknown-length
  stream reserves its admitted limit. Credentials/releases do not reset identity.
  Exhaustion maps to retryable HTTP 429; malformed scalar/array counters or formats
  refuse without repair. Counter consumption may remain after a final refusal.
- Five real-Mongo tests prove actual signed SDK HTTP execution, current browser
  denial, machine dependency and selection denial, direction-separated keys,
  revocation during DNS, realm refusal, reopening, aliases, audit, atomic quotas,
  corrupt-state refusal and isolation of identical installation IDs across Sources,
  CMS instances and sites. The composed warm anonymous query performs exactly 47
  Mongo reads, zero writes and zero Source metadata reads; foreign CMS input adds
  zero IO. This includes broker, HTTP host and SDK checks and is not comparable to
  the earlier 11-read Gateway-core-only measurement. No latency campaign was run.
- Affected Source, Gateway, SDK, native Repository state, durable command/worker
  and Surface callers: 1,124 passed, zero failed, 22,550 assertions across 355 files;
  one optional browser example test skipped. All ten static checks passed. The
  cohesive 185-line fixture retains one lifecycle for persisted setup and its real
  HTTP resources; it remains above the size guidance after review.
- The ordinary aggregate instance host and installation APIs are still to be
  switched. This production-adapter composition is exercised by the integration
  journey, not yet selected by normal cluster startup. Full verification and the
  exact candidate's native upgrade/rollback/recovery proof remain outstanding.

## Native authority persistence concerns — 13 December 2026

- Native Mongo installation and selection records explicitly use primary reads,
  majority read concern and majority/journal acknowledged writes. These settings
  override weaker parent database options rather than inheriting eventual reads
  or nonjournaled authority mutations. No reader, alias, backfill, query, index or
  business mutation is added. Existing bounded metadata/body and CAS checks remain.
- An actual Mongo journey starts from a database configured with secondary-preferred
  reads, local concern and nonjournaled writes. Captured commands confirm primary/
  majority authority reads and majority/journal writes; a disabled installation
  remains disabled after reopening. This standalone-Mongo wire/configuration proof
  is not a replica-set partition/failover or the sealed cluster crash proof.
- The complete composed warm query remains 47 reads, zero writes and zero Source
  metadata reads. Majority concern can wait for replication; no latency campaign
  was run. The cohesive indexed installation record adapter is 160 lines and remains
  intact after review. Affected native state, Gateway and actual Mongo/HTTP callers:
  465 passed, zero failed, 4,088 assertions across 130 files. All ten static checks
  passed.

## Explicit unobserved installation adoption — 13 December 2026

- `@bernouy/repository/sources/runtime/migration/mongo` supplies the private offline
  writer needed to convert reviewed official installation state without inventing
  runtime readiness. It accepts only complete current-format installations and an
  exact admitted Source. Scope, pin, connection policy, configuration and approval
  timestamps are checked before database IO. It reads no predecessor documents and
  adds no ordinary API fallback or live approval capability.
- Adoption creates revision one without an observation. Equal concurrent/reopened
  retries return that exact record; different intents, later observations, mutations
  and terminal revocations refuse without overwriting existing state. Initial
  adoption performs one absent-header read and one journaled insert; an exact
  existing retry performs two bounded reads and no write. A losing insert may add
  a duplicate attempt and one metadata/body reread. No runtime request gains IO.
- Three real-Mongo controls passed with 55 assertions. Invalid/foreign/predecessor/
  future records produce zero database operations. The composed native journey
  adopts three Sources with identical opaque installation IDs, reopens the Gateway
  and proves zero routing/audit/effects before observations. It then obtains actual
  authenticated HTTP reports from the SDK hosts, records them without changing
  authority hashes, reopens again and executes one authorized command. Replaying
  adoption after activation refuses without changing state or adding an effect.
- Affected Source state and Gateway callers: 468 passed, zero failed, 4,143
  assertions across 132 files. All ten static checks passed. Test operator setup
  now has its own responsibility; the shared host fixture is 179 lines.
- This is the current-state writer and activation primitive. The complete reviewed
  predecessor producer, credentials/selection transition, ordinary instance startup
  switch and exact release upgrade/crash/rollback/forward-recovery proof are still
  pending. The example Notes effect is test memory; this journey does not claim
  business-data or completed-receipt preservation across the real cluster upgrade.

## Official native state proposals — 13 December 2026

- The offline `maintenance/system/native-state/` producer captures a bounded
  snapshot after the existing known predecessor semantic upgrade. It accepts only
  the reviewed local official authority/account/endpoint and exact image Source
  pins. Missing Source metadata, foreign installations/accounts, incomplete core
  selections or mismatched private API witnesses refuse. No normal reader imports
  this predecessor model.
- Proposals contain native installation candidates, concrete selections, denials,
  potential authority and the expected old-snapshot checksum. They generate no
  credentials, mutate no database, create no observation and assert no readiness.
  The operator's approval timestamp is applied later, rather than inventing a
  historical approval or making a read-only proposal change with wall-clock time.
- Official logical runtime audiences use the complete CMS/site/Source identity.
  Credential slot references additionally include the installation ID and separate
  directions. Full SHA-256 domains and canonical fields avoid namespace ambiguity;
  release/build/key rotation does not change the audience. The existing authority
  and opaque installation IDs remain stable for aliases and durable identity.
- The producer compares every native machine/delegation edge with the reviewed
  aggregate authority, normalizing exact declaring capability/private API witnesses.
  A missing previous edge refuses; denials remain explicit. This is potential
  authority review, not a current actor grant. The old `ulvia/provider.connections`
  pairing service is explicitly retired from the native target selections and
  installations; its normal inventory and host cleanup remain part of the cutover.
- The focused journey passed on five isolated real-Mongo sites, including a
  disabled instance, after their known semantic migration: zero proposal database
  operations, no metadata mutations, stable repeated proposals, scoped audiences,
  preserved authority/denials, no manifest/contract fields in the proposal,
  foreign refusal, missing machine/delegation-edge refusal and mutation-after-start
  capture. Two tests passed with 122 assertions. All ten static checks passed.
- Related Source epoch, maintenance and kind-review controls passed (eight tests,
  207 assertions). The opt-in historical Forms/system and runtime-metadata files
  were then explicitly enabled: eight passed, zero failed, 196 assertions. The
  158-line proposal workflow and 151-line five-site test remain cohesive after
  review; pure refusal controls have a separate helper. No latency campaign was
  run for this offline-only path.
- These are reviewable proposals, not an applied native instance migration. The
  credential/adoption/selection transition, crash-safe persisted execution intent,
  ordinary startup/API conversion and sealed exact release proof are still pending.

## Durable native migration intent — 13 December 2026

- The offline Mongo journal stores one immutable, bounded native proposal per
  CMS/site with a fixed operator approval time. Competing preparation and process
  restart retain the winning intent. Completion is monotonic and pins the exact
  validated payload; it cannot replace a different proposal or repair corruption.
- Primary/majority reads inspect bounded metadata before loading at most 9 MiB.
  Strict nested proposal parsing rejects missing fields, unknown fields and invalid
  authority indices, including when a corrupted payload has a recomputed checksum.
  No secret material or predecessor executable data belongs in the journal.
- Three real-Mongo tests passed with 51 assertions. The combined native runtime and
  five-site proposal/schema suite passed 11 tests with 299 assertions across seven
  files. All ten static checks passed. The cohesive journal is 176 lines; its
  header projection and persisted schema have separate responsibilities.
- This checkpoint does not apply the intent, provision credentials or activate a
  host. Partial-write application and the ordinary runtime cutover remain pending.

## Offline native state application — 13 December 2026

- The application helper recomputes the complete reviewed proposal from a freshly
  read known-official snapshot before any mutation. Its caller must hold and
  repeatedly validate the stopped-writers/closed-ingress checkpoint lease. Code
  metadata, proposal and credential methods are captured before asynchronous work.
- After recording the immutable intent, it creates independent 48-byte random
  forward and return credentials for each full CMS/site/Source/installation
  identity, adopts current-format installations without observations, then commits
  the reviewed native selections and denials. It reads the already migrated native
  Source catalogue; it does not republish or overwrite immutable artifacts.
- Reopened partial attempts retain existing encrypted keys and the winning approval
  timestamp. An already committed selection must exactly match the expected review;
  observations may advance without another adoption. Final checks inspect all
  installations, keys and selections before journal completion. Revoked keys,
  occupied unrelated records, changed authority and loss of maintenance refuse.
  These checks rely on the mandatory exclusive offline barrier, not a transaction
  spanning the independent stores.
- Five real-Mongo sites, including a disabled instance, passed interruptions after
  one key, both direction keys, half the installations and the selection commit.
  Adapter restart resumes without replacing retained keys; completed retries emit
  zero business mutation commands and preserve subsequent status/selection changes.
  Separate controls cover foreign/stale proposals, preoccupied state, mid-run key
  revocation and maintenance loss. The combined application/journal suite passed
  five tests with 238 assertions. Original aggregate metadata remains unchanged.
- Final review added an observation between the selection commit and journal
  completion. Resume retains that exact observation and authority digest. The
  initial regression assertion compared a storage envelope with its DTO and was
  corrected to include the persisted record format. The final focused application
  run passed both tests with 187 assertions; the other 472 affected Gateway/native
  runtime tests passed in the broad run. The cohesive five-site journey remains
  170 lines, with refusal and observation setup in dedicated helpers.
  All ten final static checks passed; no structural error was introduced.
- This path runs only during offline maintenance, with at most 128 installations
  and existing bounded/paginated native readers; no per-request work was added.
  The operator coordinator/CLI mounting, ordinary Source startup and real runtime
  reports, business-data/receipt preservation across the complete upgrade, cold
  rollback and post-traffic forward recovery are still required.

## Offline cluster preflight and application — 13 December 2026

- The cluster coordinator scans ready/disabled known-official default sites only,
  after their explicit semantic migration. Active instance/site transitions,
  unknown epoch formats and additional predecessor installations refuse. A first
  complete pass reviews every site's proposal, native state and scoped encrypted
  credentials before any native mutation. The sealed digest includes registry
  metadata and exact proposals; approval timestamps and completion progress do not
  make a resumable plan change.
- Registry reads project at most 1 MiB per row and batch 50 records, with a 4,096
  instance bound and guaranteed cursor closure. Eight MiB of unrelated registry
  data is excluded before transfer; the five-site projected result is below
  128 KiB. Oversized relevant metadata refuses without hydration. Predecessor
  installation inventory reads at most two identifiers before fetching the one
  known record; the coordinator never calls the unbounded legacy list operation.
- Application recomputes the complete plan, uses the per-site immutable journals
  and rechecks the final digest. All sites share the global encrypted credential
  index while retaining full CMS/site/Source/installation ownership. A crash after
  one completed site resumes the same plan without rotating its keys. No normal
  startup fallback or provider actor has been added.
- The combined per-site/cluster Mongo suite passed three tests with 253 assertions
  on five sites per journey, including disabled-state retention, zero-write
  preflight, stale digest refusal, 130 unknown predecessor headers, active
  transitions, registry byte bounds, shared-key isolation and coordinator restart.
- All ten final static checks passed. The coordinator introduces no per-request
  work or new structural errors; planning retains only the current site's bounded
  proposal/authority graph, rather than all cluster proposals in memory.
- Application preparation now has an explicit read-only helper shared by planning
  and mutation. Operator/CLI integration, actual Source startup and activation,
  archive removal and sealed exact-image release acceptance remain pending.

## Protected-upgrade native maintenance worker — 13 December 2026

- `ulvia upgrade` now runs native Source preflight/application after its existing
  semantic recipe and verified cold checkpoint, before deploying/opening traffic.
  Each native worker launch checks the owned Docker project: exactly Mongo may
  run. Normal ingress, Source workers, unidentified containers and duplicate Mongo
  entries refuse. The target image declares `io.ulvia.source-state-maintenance=1`;
  online `--plan` reports the required later offline review explicitly.
- The runtime's `maintenance:sources` entry point composes the actual control-DB
  envelope crypto and global native credential registry. Planning verifies DEK
  availability in existing 250-record pages without rotating KEKs or provisioning
  key material. The plan binds the complete cluster digest and cold checkpoint
  receipt; it is fsynced privately before application. Matching retries retain it.
- Every mutation rechecks the private maintenance marker and checkpoint receipt's
  inode/content lease. Reads are capped at 8 KiB, refuse symlinks/nonregular files,
  use nonblocking open, and close descriptors on failure. Replaced/deleted gates,
  changed receipts, bad formats, clock regression and stale checkpoint plans
  refuse. Worker errors expose fixed domain codes, without keys or environment.
- The actual worker resumed a five-site Mongo coordinator interruption, retaining
  the first site's encrypted keys and completing the other sites through its own
  encryption composition. Repeat application retains the exported plan. The
  combined final run passed 13 tests with 229 assertions across eight files,
  including FIFO/link/size/privacy refusals and affected CLI lifecycle, offline
  images, backup verification and pre-opening rollback process journeys. All ten
  static checks passed.
- The CLI process peers simulate Docker/HTTP but perform real fixture filesystem
  backup work. The five-site worker fixture tests receipt binding with a controlled
  receipt, rather than verifying a complete container snapshot. These are not the
  sealed candidate-image upgrade, actual container crash/cold rollback or
  post-traffic recovery proof, which remain required.
- Review keeps the 164-line CLI deployment decision flow cohesive. The existing
  copied standalone Docker peer is now 242 lines; splitting that isolated process
  would require a separately shipped fixture module. No structural error remains.
  No per-request work was added. The ordinary host still opens its predecessor
  execution path: native startup, authenticated readiness observations, current
  API conversion, archival removal and independent runtimes remain pending.

## Signed delegation root capability witness — 13 December 2026

- Production receiver review found that native child claims retained their Source
  origin and root request ID but omitted the root capability/requested API pin.
  An operation resumed after the short delegation record expired could not
  independently identify the original delegation rule for fresh authorization.
- Delegation proofs now capture that exact root API pin and capability from the
  existing durable CMS record. Signed browser-delegation origins and command audit
  retain both fields; machine actor identity remains separate. Closed parsing
  refuses incomplete old-shaped origins instead of guessing a capability. Ledger
  persistence already owned this evidence, so its format and quota operations do
  not change. This is the unreleased native v1 baseline, not a legacy wire reader.
- Real native Gateway/SDK HTTP delegation verifies both fields with memory and
  Mongo ledgers. SDK operation enqueue retains the complete witness, including a
  distinct requested API alias, while guard-time expiry/revocation refuses before
  queue effects. Existing authority-wide aliases, browser receipt IDs, machine
  principal isolation and operation owner/receipt checks still pass.
- The affected suite passed 975 tests with 22,111 assertions across 319 files,
  including actual Mongo, native HTTP, durable queues and five-site migration
  journeys. One existing opt-in authoring browser journey is skipped. The focused
  protocol/SDK/durable suite also passed 295 tests with 2,133 assertions.
- No authority lookup or journal operation was added: the root record already
  stores the required pin/capability. Existing warm-query and durable-audit count
  controls pass. Claims/audit add bounded metadata parsing within their existing
  byte/depth limits; the cohesive claims parser is 170 lines. No latency campaign
  was needed for this metadata-only change.
- All ten static checks passed. The pre-existing three-server HTTP fixture is
  retained as one cohesive journey at 186 lines after adding the two provenance
  assertions; no structural error was introduced.
- The witness identifies trusted intent; it does not itself authorize recovery or
  bypass the live opaque delegation lease. The production receiver's fresh
  root/target grant inspection and ordinary instance startup remain the next gate.

## Production native receiver grant composition — 13 December 2026

- The native Gateway exposes a closed, exact-target authority inspection for
  host-verified receiver intent. It checks current selection, capability grants,
  binding, actor and declared machine dependencies without input/receipt framing,
  identity creation, command audit or dispatch. Ordinary invocation still requires
  its real idempotency framing and opaque delegation ticket.
- Receiver delegation inspection separately verifies the signed root witness
  against current root/target selections, all relevant denials, declared policy,
  browser membership and the origin's active credential fingerprint. Accepted
  trusted intent can be checked after ticket expiry without reading, reviving or
  consuming the transient ledger. Foreign/stale targets and grant-time revocation
  refuse. These remain optimistic authority snapshots, not distributed transactions.
- `createNativeSourceGateway().receiverAuthority` composes the SDK live/recovered
  hooks with current scoped stores and private authority-alias resolution. CMS
  subject IDs remain inside Core; the original alias remains in handler context.
  Live checks retain lease expiry; trusted stored-target checks retain current
  actor/realm/target authority independently of transport expiry. The SDK's separate
  recorded verifier still owns worker execution mode and input authorization.
- Actual Mongo/HTTP SDK receivers now use this production grant composition.
  Membership/realm revocation after Gateway dispatch prevents the Source effect;
  command audit conservatively records an unknown outcome after that wire dispatch.
  Current actor/realm refusals also apply to the stored-target grant hook. That
  focused hook test is not a full production queue/restart journey.
- The focused run passed 78 tests with 914 assertions. The broader Gateway, SDK,
  real HTTP and durable receipt/operation callers passed 346 tests with 2,821
  assertions across 105 files. All ten static checks passed. The cohesive authority
  workflow/shared host fixture remain 151/179 lines; no structural error remains.
- Controlled warm measurements compare the prior committed SDK fixture policy
  (`6220c8f84`) with these production receiver checks, using identical current
  Gateway/storage code and admitted test Sources:

  | Invocation | Mongo reads before → after | Writes before → after | Internal HTTP calls before → after |
  | --- | --- | --- | --- |
  | Anonymous query | 47 → 54 | 0 → 0 | 1 → 1 |
  | Administrator query | 183 → 264 | 0 → 0 | 4 → 5 |
  | Source command | 74 → 94 | 4 → 4 | 1 → 1 |

  All six samples read zero Source catalogue metadata. The anonymous regression
  now locks the seven additional reads: one fresh receiver route and its final
  fence. Source command writes remain the two audit and two quota mutations. The
  administrator path independently inspects Access again and remains expensive;
  these counts are a limit to address during mounted-runtime performance work,
  not evidence of optimized latency. Measurements are recorded under
  `artifacts/source-refactor-2026-12-13/receiver-cost.jsonl`.
- This closes the missing recipient grant primitive. Ordinary instance startup,
  current Installations APIs, observation refresh/activation, runtime ownership,
  mTLS and exact-image migration/rollback/forward-recovery acceptance remain pending.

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

## Native Source authoring evidence

- CMS Authoring exposes `prepare-source`, `publish-source` and the existing full
  `get-source-snapshot` with `kind: source`. Contract/Provider-manifest authoring
  capabilities and their DTOs are removed, without introducing authoring aliases.
  Preparation, exact publication, private retention and deployment remain separate.
- Complete SDK descriptions and split capability/mock/document trees share one
  native compiler with the CLI. Metadata is normalized and verified before asset
  IO. Every asset component and terminal file must be regular and nonsymbolic;
  mixed complete definitions and fragment trees refuse. The shared fragment tree
  scanner now also checks its root directory, and JSON reads are bounded before
  allocation. Tests compare canonical bytes across both authoring formats.
- Remote preparation reads Source metadata only. Exact ancestors remain available
  to private collection/workflow witnesses without becoming new available
  dependency roots. Local disconnected preparation performs no remote read.
  Catalogue queries and exact metadata coalesce within one preparation, with
  64-coordinate/64-query/128-request/four-flight/8-MiB limits. A two-capability
  requirement on one Source performs one catalogue query, one metadata download
  and zero asset reads. Three-node ancestry downloads each metadata record once;
  later private API ancestor reads perform no additional network request.
- Prepared asset references now carry `sourceId` and a native Source digest.
  Namespace ownership, account/PAT revocation, per-instance isolation, exact
  source/fixture pins and quota fences retain their existing checks. Restarted
  publication resumes a verified receipt without rebuilding or reuploading;
  lost commit responses retry idempotently. Refused changes leave publication
  state unchanged. This is publication recovery, not an instance upgrade proof.
- Source/SDK/CLI/authoring acceptance: 208 passed, zero failed, 898 assertions.
  Additional policy controls passed eight tests/73 assertions, including withdrawn
  ancestors and disconnected evidence. Static `check`: all ten stages passed.
- Reviewed Source-specific download logic moved into its own transport helper;
  the existing generic publication client is smaller than before this gate and
  remains cohesive above the 180-line guidance threshold. No directory-fanout
  error was introduced. Runtime invocation costs are unchanged; these new bounded
  reads run only during explicit authoring/preparation or asset transfer.
- Ordinary public Repository catalogue/upload/download kinds still include old
  artifacts until the next gate. Current private Gateway installation/report
  models also remain. Previous private snapshots with contract-owned asset pins
  require explicit predecessor conversion; no implicit parser alias was added.
  Source-only storage, independent runtimes, mTLS and native release validation
  remain unfinished. The historical Source digests from earlier gates no longer
  describe the changed Authoring definition and documentation.

## Source-only public catalogue evidence

- Registry catalogue, search, publication, transfers and snapshots accept Sources,
  collections and Workflows only. Search exposes `sourceId`/`sourceIds` and indexes
  verified inherited capabilities. CLI release/push/pull use the same three kinds.
  Invalid archived contract/Provider files cannot enter public discovery; explicit
  retired-kind requests refuse without changing published releases or snapshots.
  Current immutable collection/Workflow requirement fields remain unchanged.
- Filesystem Source pages share exact ancestors, reducing three-node page reads
  from six metadata file reads to three. Both filesystem and Mongo page admission
  refuse above 32 MiB including ancestors. Mongo retains only bounded immutable
  metadata bytes globally; verified admission graphs remain request-local.
  Cold three-node Mongo pages make three head and three artifact reads; warm pages
  make three head reads and no artifact reads. A warm leaf point lookup now rechecks
  three heads rather than one to bound and verify its complete graph. Metadata
  pages never hydrate assets; cursor continuation excludes the previous page.
- Source fixture examples are limited to 8 MiB each and 64 MiB combined, compatible
  with single-document Mongo blob storage. SDK snapshots check bounds before mutable
  buffer copies; compilation refuses oversize examples before hashing. CLI preflight
  reserves declared Source bytes before loading another bundle, and retained push
  payloads including editable snapshots share a 512 MiB command-local bound.
  Streamed business output bounds remain independent. Known current system fixture
  descriptions fit these bounds; arbitrary previous Source inventories are not
  claimed compatible without migration preflight.
- Source-only acceptance: 541 passed, zero failed, 3,261 assertions. Seven optional
  tests were skipped (native image publication and separate account/Mongo namespace
  journeys); this run does not replace full verification. Three real isolated Mongo
  controls passed, including maximum-size fixture roundtrip, page volume refusal,
  exact ancestors, cursors and a separate empty database. SDK fixture review then
  passed 34 tests/131 assertions. Static checks passed all ten stages after the
  shared fixture-guard review. Full verification follows this checkpoint.
- Distribution tests exercise authenticated Registry publication/refusal/retry with
  simulated external image/npm registries. No distribution was published. Their
  fixtures now use native Source artifacts and receipt paths. Explicit historical
  maintenance authoring fixtures remain isolated from current CLI authoring.
- Review: request authority and namespace/PAT generation fences remain in their
  existing boundaries; no authorization decision enters immutable metadata caches.
  Invocation paths gain no network hop. Read-time admission trades additional warm
  ancestor head checks/validation for bounded graph ownership; no production latency
  measurement is claimed. Existing large orchestration/index/receiver files remain
  cohesive; this gate adds no blocking directory fanout finding.
- Private Gateway/SDK descriptor models, native installation/report state, archived
  folders/yank format conversion, independent runtimes and mTLS remain unfinished.
  Existing predecessor upgrade journeys have not validated this candidate yet.

## Global caller review following public cutover

- The first full verification exposed remaining current public callers using
  retired kinds: Registry integration fixtures, HTTP discovery controls and
  Repository performance preparation models. They now use admitted Sources and
  Workflows. Immutable collection/Workflow requirements retain their wire fields.
  Workflow setup uses `artifacts.commit`; the narrower catalogue bindings keep
  their two-kind inputs, while expanded artifact bindings exercise all three.
- The Edge command cache now explicitly classifies `prepare-source` and
  `publish-source` as neutral. Removed command IDs no longer appear in this table.
  The exhaustive official-command test checks every admitted command's policy.
- Reviewed current private execution-view digest changes are limited to Authoring,
  Repository and Installations. Their changed API/kind/document metadata explains
  each new digest; all other current HTTP golden pins remain unchanged. Historical
  release fixtures are untouched. The historical Contract evolution control keeps
  checking unchanged domains; the three Source-epoch APIs are not republished as
  evolved Contract artifacts. Native future Source evolution remains enforced.
- Affected public caller controls passed 52 tests/841 assertions, including signed
  authority, invalid requests without reads, bounded native download streams,
  metadata integrity, Source documentation roundtrip and exact private build pins.
  Static checks passed all ten stages. No measured performance campaign was run.
- Full verification is not green: the existing five-demo migration currently
  refuses `SYSTEM_MIGRATION_DOMAIN_CHANGED:ulvia/cms.authoring`. This is a real
  missing cutover recipe after the deliberate API change. Do not remove the
  semantic guard or treat old migration evidence as proof. Exact predecessor
  policy, catalogue archival/publication expectations and the native instance
  model still require the planned migration work before release acceptance.

- That verification also stops at the separate performance TypeScript stage:
  the old Installations catalogue performance fixtures still publish grouped
  Contract/Provider manifests. Their native remodel depends on the pending
  installation/runtime support model. The six old system-migration Mongo controls
  currently refuse the changed API boundary. Browser capture, Content lifecycle
  and Forms Mongo stages ran; these partial successes are not a full verify pass.

## Inherited-only and alternative Source execution

- A native Source may pin a parent without adding capabilities or events. Native
  graph re-reading and owner resolution retain the exact parent. Root descriptions
  still need a declaration; the historical Contract parser remains unchanged.
- `implementSource(source, { handlers })` captures a complete typed alternative
  handler table, including inherited operations. Alternative dependency types
  survive compile, shipped-artifact loading and mounting. Missing/extra handlers
  refuse before any service projection. Signed calls can request the parent API;
  foreign Sources/instances and denied calls cannot execute it.
- Review found that borrowed defaults could previously drop parent outbound
  requirements when describing a child. Default bindings now require each exact
  ancestor dependency and declared delegation policy. Complete alternative handlers
  replace borrowed execution and may declare different policies. Refusals happen
  before service projection. No extra invocation/network operation is introduced.
- Source/SDK controls passed 131 tests/455 assertions, including dependency-policy
  erasure/weakening refusal and successful complete replacement. The SDK type
  fixture passes with negative coverage, result and dependency checks. All ten
  static checks pass. Public installation/report/Gateway models and the actual cutover
  migration remain pending; this does not repair the earlier full-verify failures.

## Native execution model constraints

The next implementation replaces the normal installation/selection/report path,
not its labels. Its acceptance must preserve these distinctions:

- A selected executable Source has one concrete exact Source reference. Its exact
  ancestors provide API aliases; two selected implementations of the same ancestor
  are ambiguous. A runtime build proves exact supported digests independently.
- An installation approves one concrete Source release for a CMS instance/site
  and an external runtime account. Build updates may retain that pin only when
  the replacement code supports it exactly. Different tenants may use different
  approved Source versions on the same compatible runtime build.
- Installation identity is scoped by Source identity and CMS instance/site. The
  explicit predecessor conversion can retain the existing opaque installation ID
  for each formerly grouped Source. Every new authority lookup must include the
  Source identity; a bare installation ID must not authorize another Source.
  Preserve existing reverse connection IDs and receipt caller identities too.
- `authorityId` is host-owned and independent from Source identity. Known official
  installations retain their existing shared authority identity so user aliases,
  receipt IDs and principal fingerprints do not change. Fresh external authority
  assignment must never accept provider-supplied identity assertions.
- Admission, approval, selection, observation/readiness and execution grants remain
  separate. A runtime report cannot add a supported release or permission to an
  approval. Validate native Source/instance authority before old-format receipt
  lookup; retain the private v1 cryptographic serialization where rekeying is
  impossible, without accepting old public invocation/catalogue protocols.
- Dependency checks and machine/delegated grants resolve native exact lineages,
  with request-local count/byte bounds and no mandatory Contract/Provider artifact
  projection. Missing mandatory fields and historical formats refuse normally.

## Native runtime state foundation

- `@bernouy/ulvia-sources/runtime` defines strict Source installation, selection,
  report and observation types. Installation approval contains one exact native
  Source pin, plus explicit CMS instance/site scope and a distinct pinned remote
  runtime/account audience. Host-owned `authorityId` preserves the predecessor's
  alias/receipt authority independently from Source identity. Installation readers
  require the Source identity as well as scope and opaque installation ID.
- Pure parsers snapshot/freeze owned data, reject legacy fields/formats and all
  missing mandatory fields, require separate secret references for credential
  directions and validate timestamp ordering. Validation checks an admitted exact
  Source, executable connection, approved origin and configuration schema.
- Reports cannot assign authority or additional implementations. Exact Source,
  remote account/audience and build range must match; readiness additionally needs
  an enabled installation and a fresh, nonfuture CMS observation. Reported build
  hashes are observations, not remote code attestation or added authority.
- Initial native state/Source SDK controls: 25 passed/155 assertions. Static checks
  passed all ten stages after the finite-clock guard review.
  This is a pure model foundation: production stores, normal Gateway paths, mTLS,
  alias/receipt migration and native upgrade acceptance are not wired by this gate.

## Native Source policy and shipped claim coordinates

- Source delegation selectors now use `sourceId`; Source requirements already do.
  Native readers and normalizers reject old `contractId` selectors and mixed
  coordinate objects. Policy arrays remain bounded and retain sensitivity/effect
  semantics through the explicit private engine boundary.
- Shipped Source artifact implementation claims also use native requirement and
  delegation coordinates. Claim fields are closed and validated before attachment.
  Captured policy ordering survives build/load without invoking factories. Missing,
  old or mixed coordinates refuse before service projection.
- Explicit build/migration helpers map the retained code engine's policy in each
  direction. They create no new published Contract/Provider artifact and do not
  make historical native JSON acceptable. The transitional `apiDigest` still binds
  the current private code plan until its native receiver replacement.
- Source/SDK policy acceptance: 139 passed, zero failed, 543 assertions. Aggregate
  artifact/CLI transfer/discovery and retained-loader controls: 19 passed/83
  assertions. Negative SDK type fixtures and all ten static checks pass. No extra
  invocation/storage/network operation is introduced; these policy checks run at
  definition, admission, build and attachment boundaries.
- Normal production selection/Gateway models and the earlier full-verify migration
  and performance-model failures remain pending. Current Source descriptions with
  delegation receive new canonical hashes; historical bytes are not rewritten.

## Native Source selection planning

- `planSourceSelections` resolves native admitted Source digests and complete exact
  ancestors directly, without Contract/Provider artifact admission. Selections,
  installations and site denials snapshot before asynchronous reads. Every lookup
  includes CMS instance/site and the Source/opaque-installation coordinate.
  Cross-instance input and unapproved installation aliases refuse before Source IO.
- Concrete, requested and declaring-owner identities remain distinct. A dependency
  on a parent uses that parent's exact version, not the implementation's version.
  Shared ancestor implementations are ambiguous. Selected withdrawn roots refuse;
  readable withdrawn ancestors do not become selected dependency roots.
- Native machine/delegated authority expands exact capabilities. Site denials apply
  to concrete/requested/owner aliases, preventing alias bypass. Query origins cannot
  delegate commands; existing sensitivity selector semantics remain intact. Role,
  user authorization, actual readiness and live revision fences remain host-owned.
- Bounds: 128 selections, 256 installation snapshots/4 MiB, 512 unique metadata
  coordinates/32 MiB, 4,096 dependencies, eight dependency levels, 8,192 alias
  capability candidates, 1,024 machine/delegated grants and 262,144 delegation
  comparisons, including no-match scans. Result serialization is at most 8 MiB.
  Denial indexes are private weak entries keyed only by parsed immutable policy;
  each policy has at most 4,096 denials and a 2 MiB input budget. Failed parses
  retain no index and mutable caller objects never become cached authority.
- Source/SDK acceptance: 151 passed/610 assertions; static checks: ten passed.
  New native controls include zero additional hashes on a three-record ancestry
  plan, three metadata reads, foreign-scope refusal without reads, policy snapshots,
  alias denials, optional/mandatory dependencies, cycles and shared-tail DAG depth,
  inherited version ranges, metadata volume and successful/no-match grant bounds.
- This pure plan is not persisted or used by normal Gateway routing yet. Stores,
  mutation workflows, invocation protocols and exact predecessor conversion still
  need the next integration gates; the full verify failures remain unresolved.

## Native Source installation persistence evidence

- `@bernouy/repository/sources/runtime` provides an explicitly instance/site-bound
  installation command service and memory adapter; `./sources/runtime/mongo`
  provides the composition-root Mongo adapter. The native collection is
  `cms_source_installations`. Readers neither consult predecessor collections nor
  synthesize missing state. Composite keys include instance, site, concrete Source
  and retained opaque installation ID.
- Approval checks the exact admitted available Source, endpoint/configuration,
  report Source/account/runtime/build and a five-minute preparation window. Host
  authorization and authenticated report acquisition remain mandatory; this is a
  trusted command boundary, not a directly mounted public approval endpoint.
  Reapproval preserves account, runtime, authority and installation identity and
  refuses release changes until a reviewed upgrade workflow exists.
- Atomic insertion and revision CAS produce one winner in concurrent creation and
  mutation tests on memory and real isolated Mongo. Revocation is terminal.
  Observation changes advance revision without changing the installation authority
  digest. Reapproval preserves administrative status and replaces the observation.
  Refused identity, policy, stale-clock, stale-revision and foreign-tenant changes
  leave stored business state unchanged. Inputs are captured before asynchronous IO.
- Mongo reads validate small headers before loading projected canonical bodies.
  A page issues two reads, at most `limit + 1` headers and `limit` bodies, with a
  combined 8 MiB body budget. Server-side byte equality prevents hydration of an
  underdeclared oversized body; explicit projections exclude unknown large fields.
  Cursors bind instance/site/filter. Empty pages use one read. A single lookup
  uses two reads when stable, or refuses after three bounded revision attempts.
  Two compound indexes support scoped and Source-filtered pages.
- Native readiness now also refuses an observation older than approval and a clock
  older than installation state. Persisted observations require matching pins,
  account/audience and non-predating timestamps. Strict body/header integrity,
  explicit fields and authority digests survive adapter reconstruction.
- Source/SDK/storage regressions including signed local HTTP calls and four real
  Mongo installation controls: 328 passed, zero failed, 1,613 assertions. The
  focused storage suite passed 14 tests/170 assertions. All ten static checks pass.
  No measurement campaign was needed: the tests count database reads, selected
  rows and returned body bytes. The memory adapter keeps its development inventory
  in process; production read bounds above describe the Mongo adapter.
- Normal production still uses the predecessor installation/selection services.
  Native selection persistence, host authorization/wiring, authenticated report
  probing, explicit migration, durable identity replay and final native upgrade
  proof remain unfinished. These passing adapter tests do not establish cutover.

## Native Source selection persistence evidence

- Native selections use `cms_source_selections` and
  `ulvia-source-selections/v1`, with mandatory instance/site, revision, exact
  selections, explicit capability grants, update time and review evidence. The
  review stores the native plan digest and the scoped installation authority
  digests used by that review. It does not serialize a second Provider model.
  A persisted review is intent/evidence, never sufficient dispatch authorization.
- `SourceSelections`, `CatalogueSourceSelectionDependencies` and memory/Mongo
  adapters are exposed through the native runtime subpaths. Preparation reads
  only selected installation references, in batches of four. It retains at most
  4 MiB of installation snapshots; a 20-record bound control stops after 12
  bounded reads, before any Source metadata access. No full installation or
  catalogue-history inventory is loaded to review a selection change.
- Installation authority metadata uses one projected query for at most 128 exact
  scoped references. Mandatory SHA-256 metadata is checked against canonical
  installation bodies on full reads. Count, coordinates and missing/hash fields
  are validated before that metadata can form a review. Observations do not
  invalidate an unchanged approval; status/configuration/credential changes do.
- The complete proposed native graph is planned before revision CAS, with a final
  relevant-Source availability/pin and installation-authority recheck. Invalid,
  foreign, withdrawn, stale-clock, stale-revision and changed-approval proposals
  leave selection state unchanged. Input, policy and reference arrays are captured
  before asynchronous reads. Competing replacements have one winner on memory
  and real Mongo, including adapter reconstruction.
- This is optimistic review across records, not an atomic multi-collection
  authorization transaction. A dependency may change after the final check;
  the native Gateway must independently fence current route and caller authority
  before dispatch. Installing these stores alone does not provide that wiring.
- Mongo selection reads use two projected queries for a stable record, with a
  3 MiB body cap and server-side byte equality. Oversized declared headers refuse
  after one metadata read; underdeclared bodies are not hydrated and refuse after
  three bounded attempts. Missing fields and old coordinates/formats fail without
  repair or predecessor fallback. Public library readers expose no cached mutable
  authorization decision.
- Source/SDK/storage acceptance: 340 passed, zero failed, 1,742 assertions,
  including six real Mongo installation/selection controls and signed HTTP SDK
  journeys. All ten static checks pass. No invocation-path performance claim is
  made: the production Gateway still uses predecessor services. Tests directly
  assert metadata/body read counts, loaded bytes, scope and refusal isolation.
- Installation tests now live under `runtime/installations`, and selection tests
  under `runtime/selections`, keeping their domain responsibilities distinct.
  Normal host/store/API wiring, native wire/receiver authority, durable receipt
  replay, explicit migration and native upgrade/recovery acceptance remain pending.

## Native Source signed protocol boundary

- `@bernouy/cms-gateway/source/protocol` defines
  `ulvia-source-invocation/v1`. It has mandatory CMS instance/site, remote runtime
  audience/account, concrete Source, exact requested ancestor, installation,
  installation-authority digest, capability, HTTP binding and explicit actor.
  No missing field is inferred from predecessor token fields or a runtime report.
- Native HMAC keys/signatures use separate key/signature domains. Native and old
  Provider tokens reject each other, including a native envelope signed under the
  predecessor domain. Bounded key selectors are untrusted until verification.
  Tokens are at most 8 KiB, leases at most 30 seconds with five seconds of clock
  skew. Segments use canonical base64url, strict JSON and closed bounded fields.
- User aliases, system actors, exact Source-machine provenance, root delegation
  and delegated-browser provenance have separate shapes. Mixed privilege claims,
  unknown fields, missing provenance, invalid leases, tampering, duplicate JSON
  keys and wrong/rotated keys refuse. Event ancestry remains bounded to 32 hashes.
  A bearer signature does not replace tenant authorization or the planned mTLS.
- `prepareSourceInvocationVerifier` resolves exact code-owned ancestry once.
  `checkClaims` validates receiver scope, Source pins, parent capability visibility,
  HTTP binding and basic browser access before any mutable-state read. `check`
  additionally verifies a current enabled installation, exact account/audience,
  stable authority and the approval hash. Config/credential/approval changes
  invalidate an old token; an observation-only revision does not.
- The verifier retains only immutable admitted metadata and at most 8,192 alias
  capability references. It caches no installation or authorization result. A
  three-level mount reads two ancestors; subsequent checks perform zero metadata
  IO and one bounded installation hash per full check. Root-only mounts perform
  no metadata IO. Host-supplied scope is captured before ancestor IO.
- The final native protocol suite passed 12 tests/136 assertions and all ten static
  checks passed. The cohesive target-control test remains 157 lines, covering one
  mount/check lifecycle. These are protocol and target controls, not evidence that
  the normal SDK receiver or Gateway dispatch uses the new wire yet.
- Next: Source-native receiver options and current-installation fences, preserving
  the explicit stable authority for private receipt serialization. Then native
  Gateway routes/dispatch and host wiring. Existing grouped runtime models, normal
  Provider-token callers, installation APIs, explicit migration, independent
  Source listeners, mTLS and exact native upgrade/recovery proof remain unfinished.
- The final combined Gateway/Source/SDK regression run passed 431 tests, zero
  failures and 2,028 assertions, including the native preflight and existing
  signed HTTP callers. Normal Source SDK callers still used the previous wire in
  this run; their forthcoming native migration is a separate acceptance gate.

## Native Source SDK receiver evidence

- `await createSource(build, dependencies, options)` now requires native signed
  claims, an explicit `SourceReceiverScope`, a current-installation/body and
  authority-metadata reader, and explicit host authorization. It rejects the
  predecessor wire. `SourceRuntimeOptions` no longer aliases Provider runtime
  options. Scope, callbacks and durable/schema adapter methods are captured before
  asynchronous native ancestry preparation and before service factories execute.
- Native Source/binding/tenant/account/audience preflight precedes mutable reads.
  The actual HTTP method/path must match the signed binding. Current approval
  is validated before decoding/execution; metadata fences bracket authorization.
  An additional authority/lease fence precedes keyed receipt access and operation
  enqueue after a potentially asynchronous domain guard. Receiver-owned late
  refusals return 403 without requiring an authored capability error declaration.
- A valid ordinary request performs one bounded installation-body lookup, two
  authority metadata lookups and one installation hash. Keyed execution or default
  enqueue adds one metadata lookup immediately before its durable host port.
  Internal schema resolver checks add their own authorization fences. Foreign
  scope/binding/old-token controls perform zero installation reads. An explicit
  policy denial needs the initial body lookup and one metadata lookup. Tests count
  these library calls; Mongo point-body reads still cost two database operations.
- Only weak request-keyed immutable snapshots are retained while requests live;
  there is no global pending-load or mutable-authorization cache. The composition
  root remains responsible for server concurrency and credential/report transport.
  Code-owned ancestry/bindings are prepared once, not read on every invocation.
- Native authorization exposes the actual capability/declaring owner. Internal
  schema resolvers retain the signed root claims and set `internalResolver`;
  they do not invent another signed grant. Resolver denial prevents business
  execution, and input-dependent DTO checks/seals still pass through actual HTTP.
- Live handler/host-port contexts retain full native root provenance in
  `sourceInvocation`. Private execution keeps the host-owned stable authority and
  uses CMS instance scope, separating two CMS tenants sharing one runtime audience.
  The private v1 JSON-command actor-kind omission is preserved explicitly; complete
  native actors remain available in root provenance. These choices do not replace
  the required replay proof for real predecessor receipts and queued operations.
- Alternative inherited Sources, shipped artifact loading, actual signed HTTP,
  invalid writes, foreign scopes, denied replays, host-policy mutation during
  mounting, revoke/expire during host authorization and during a default guard,
  and native enqueue provenance are covered. Missing native options/durable
  adapters refuse before service initialization. SDK negative type fixtures pass.
- Final Gateway/Source/SDK/native-storage acceptance: 464 passed, zero failed,
  2,419 assertions, including six real Mongo controls. All ten static checks pass.
  The existing shared relay remains cohesive at 285 lines: the added trusted
  refusal branch belongs beside its existing wire-error mapping. The 167-line
  keyed test exercises the same scope/replay/late-guard lifecycle without an
  artificial split. No directory-fanout error was introduced.
- The test-only broker supplies native tokens to the existing generic Gateway
  transport while route storage still uses transitional API/manifest witnesses.
  This is explicit harness composition, not a production old-token reader or a
  normal-runtime fallback. Generic native Gateway routes, an 8-KiB-capable native
  network broker, installation APIs/normal host wiring and native report transport
  remain pending. Current Source compilation/receiver registration still uses
  private API execution views; their removal is not marked complete.
- Persisted queue context/provenance, Source-machine receipt identity inheritance,
  actual completed-operation/keyed-receipt replay, explicit migration, independent
  listeners/artifacts, mTLS and final native upgrade/rollback/recovery journeys
  remain required. Normal aggregate production still calls `createProvider`.

## Native Source route resolution evidence

- `@bernouy/cms-gateway/source` exposes native route/metadata interfaces and
  `CatalogueSourceRouteResolver`. It consumes exact Source metadata, native
  selections and current native installation/report state. Routes retain the
  concrete Source, exact requested ancestor and declaring capability owners;
  they contain no Provider manifest or admitted Contract projection.
- Native selection state parsing belongs to Platform and is shared by persistence
  and Gateway. Persisted selection documents now require a canonical state digest;
  scoped `current()` reads return only revision/digest metadata. Body reads bind
  the exact header revision/bytes/digest. Installation authority metadata also
  carries the observation revision: reports do not change approval authority, but
  a report change invalidates a prepared route's readiness snapshot.
- A resolver owns one instance/site and one bounded selection graph. Graphs retain
  at most 32 MiB of canonical metadata, 512 lineage nodes and 8,192 capability
  aliases, with one graph preparation in flight. Unknown scopes and forged routes
  refuse before any IO. Current grants, observation freshness, selected pins,
  authority hashes and reviewed approvals remain independently fenced. An approval
  changed after graph review requires a reviewed selection replacement; the future
  connection workflow must coordinate that under its maintenance fence.
- Immutable metadata caches use complete Source/version/digest keys, at most 128
  entries and 32 MiB canonical metadata, plus at most eight pending loads sharing
  a separate 32 MiB retained-input budget. Pending duplicates coalesce; excess
  concurrency refuses before issuing another read. Failed loads release their
  budget and can retry. Entry/byte eviction and large concurrent lineage controls
  pass. These are canonical-data/count bounds, not a measured JS heap budget.
- `sourceMetadata` preserves verified native metadata while dropping documentation
  and fixture blob handles. Route caches retain these metadata-only admissions.
  A three-level cold graph reads each Source once through the supplied port and
  performs zero extra admission hashes; a warm graph performs zero Source reads.
  Withdrawal/publication availability is not inferred as new authority for an
  already selected immutable pin. Reports cannot add releases or capabilities.
- The isolated real Mongo journey measures five database reads per warm route:
  two small selection metadata reads, one installation header/body pair and one
  current installation metadata read. It loads no Source metadata, selection body,
  assets or predecessor catalogue. Initial selection graph loading additionally
  reads the exact native selection body and Source metadata. Grants/report changes,
  stale/future observations, revocation, altered approval and mid-read races refuse.
- Native storage/caller acceptance passed 477 tests, zero failures, 2,523 assertions,
  including seven real Mongo controls and signed SDK HTTP journeys. All ten static
  checks and SDK negative type fixtures pass. The Mongo installation adapter stays
  cohesive at 156 lines after metadata-header handling; no fanout error was added.
- This is native route resolution, not yet normal Gateway invocation or runtime
  wiring. Native transport, actor/grant/dependency/delegation enforcement, response
  validation/seals, audit/identity ordering, authenticated control packets and
  host wiring remain required. Generic invocation still uses predecessor routes.
  Full verification, explicit known migration, actual durable replay, independent
  listeners/artifacts, mTLS and exact upgrade/rollback/recovery proof remain pending.

### Native Source HTTP transport checkpoint (2026-12-12)

- `@bernouy/cms-gateway/source/http` now exposes `SourceHttpTransport` and its
  native request/network ports. `./source/node` exposes `NodeSourceHttpNetwork`.
  Neither needs a Contract release projection or Provider manifest. Exact Source,
  requested ancestor, CMS/site, remote runtime/account, approval digest, binding
  and complete actor provenance travel in the native invocation protocol.
- The Node boundary captures input before asynchronous DNS, validates every
  address, pins the selected address while retaining approved Host/SNI, and only
  then calls the mandatory host authorization broker. Broker output must match
  every prepared claim and cannot extend the prepared lease. Envelope comparison
  does not verify a signature: the trusted broker grants authority and the SDK
  recipient independently checks signatures and current approvals. DNS changes,
  mixed/unsafe addresses, reserved headers and foreign broker scopes refuse
  before socket dispatch. No implicit credential-only broker is available.
- Binding construction and bounded response decoding are shared with the existing
  transport. JSON stays capped at 64 MiB by default; binary limits are the minimum
  of admitted bounds and the host's default 10 GiB ceiling. Binary streaming checks
  declared Content-Length through EOF, keeps HEAD metadata bodyless, and enforces
  inactivity and cancellation. Wrong status/schema, redirects, encoding and
  undeclared response effects refuse. Each request compiles one admitted binding;
  transport adds no catalogue, selection or installation database read itself.
- Review found reader locks retained after EOF/cancellation and uploads continuing
  after an early server response. Shared readers now release locks on every exit
  and do not await untrusted cancellation hooks. Partial uploads stop, preserve the
  response and cannot reuse their connection. The Node response bridge discards
  late events after cancellation and rejects truncated bodies. Tests cover stalled
  cancellation, input overflow, backpressure, response limits and late adapters.
  Native metadata caches and route read counts are unchanged by this transport.
- The real local HTTP journey composes native catalogue, approval and selection
  stores, `CatalogueSourceRouteResolver`, native network/transport and `createSource`.
  CMS and remote runtime IDs differ. It proves reads, authorized writes, a native
  lease above 4 KiB, foreign tenant/pin refusals, denied and invalid writes without
  effects, and revocation during DNS before dispatch. It uses no legacy manifest
  witness. The gateway/Source/SDK/native persistence acceptance suite passes 651
  tests, zero failures, 4,061 assertions, including seven isolated real Mongo
  controls. SDK negative type fixtures also pass.
- Response helpers remain cohesive at 159/161 lines and the existing transport at
  180 lines; splitting their individual state machines further would obscure their
  cleanup paths. Native exports add one eight-entry informational directory finding;
  no blocking fanout is introduced.
- This checkpoint does not wire normal aggregate invocation or grant a native
  machine/delegation path. Generic Source invocation, actor/grant/dependency and
  delegation enforcement, dynamic schema seals, durable audit/identity ordering,
  control handshakes and runtime host wiring remain required. mTLS, native queued
  provenance, known-state migration, complete verification and actual release
  upgrade/rollback/recovery proof are still pending.

### Native generic invocation checkpoint (2026-12-12)

- `@bernouy/cms-gateway/source` exposes `SourceCapabilityGateway`, native
  invocation/transport/identity/audit/schema ports and exact target pins. The core
  consumes native routes directly. It does not construct an admitted Contract or
  Provider manifest. The same HTTP transport is a native generic dispatch adapter;
  an omitted binding selects an admitted HTTP exposure, while an explicit binding
  must match exactly. Protocol-neutral adapters retain responsibility for their
  admitted wire exposure and bounded IO.
- Caller JSON, actors, ports, representation and expected target are captured
  before asynchronous reads. Unknown fields, accessors, invalid metadata and
  foreign CMS/site scope refuse before catalogue/installation/identity/audit IO.
  Browser access levels and current capability denials apply to concrete,
  requested and declaring-owner identities. Machine calls require their exact
  selected Source pin/installation, compatible declared requested-API dependency,
  matching selection review and current host credential/grant inspection. A
  dependency on an ancestor API does not grant every concrete alias. Root and
  origin approval/readiness changes invalidate prepared authority.
- Browser subjects always become stable authority aliases before crossing the
  native Source wire, including public user calls. Authorization revisions stay
  in host scope. Commands require durable audit, alias before their started
  marker, transport-consumed single-use final authority and a terminal marker.
  Pre-dispatch refusals record rejection; uncertain dispatched commands expose
  `outcome_unknown` with their request ID and never retry themselves. Invalid
  input and rejected authority do not run handlers. Keyed commands require their
  external key before audit; durable receipt execution/replay remains SDK/host-owned.
- The Node adapter runs the core's final host fence after DNS and credential
  preparation, then checks the signed lease again before socket dispatch. The
  core checks current authority after domain validation and asynchronous output
  resolution. It does not cache mutable actor or grant decisions. An ordinary warm
  native call performs 11 database reads: five selection metadata reads and six installation reads
  (one header/body pair and four current headers). The real Mongo journey measures
  those counts, zero Source/selection-body/asset/predecessor reads, and three host
  grant checks. No latency/CPU or production throughput claim is made here.
- Input-dependent DTOs resolve through ordinary nested native invocations pinned
  to the declaring Source on the same approved installation. The graph is bounded
  to 128 calls/eight nested levels. Mandatory native schema seals retain CMS/site,
  authority, installation, declaring Source, resolver and resource/version identity;
  release/build/credential and actor revisions cannot reset them. Both SDK and
  Gateway independently refuse schema drift without a new resource version. A real
  signed HTTP journey proves valid input/output, malformed DTO refusal before the
  business call, resolver denial and each seal authority's drift protection.
- `SourceRuntimeOptions.schemaVersions` is now native. A private receiver hook
  passes actual native installation/declaring Source and signed root actor to the
  host, with current approval checks before/after sealing. It does not fabricate
  a reverse connection or serialize native fields into old seal records. Private
  predecessor receiver scopes remain unchanged for still-unconverted callers.
  A negative type fixture rejects assigning that predecessor store to native options.
- Domain outcome metadata rejects arbitrary browser headers, malformed status,
  streams and session effects. Shared protocol-neutral binary validation now
  releases readers on EOF, invalid chunks, overflow and cancellation without
  awaiting untrusted cancellation hooks. A revoked in-flight binary query cancels
  its withheld result. Existing Gateway and SDK callers remain in acceptance.
- This checkpoint passes 671 acceptance tests, zero failures, 4,222 assertions,
  including seven isolated real Mongo controls, native HTTP and both receiver
  branches. All ten static checks and SDK negative type fixtures pass. The existing
  receiver relay remains a cohesive 287-line state machine after adding its native
  seal hook; its pre-existing size warning is retained. The generic binary validator
  stays cohesive at 155 lines. No blocking directory fanout was introduced.
- Native browser delegation is not mounted: supplied tickets refuse explicitly,
  and no root delegation ticket is issued yet. Its bounded ledger, current actor
  revision and credential fences, quotas and stream lifetime are next. Native
  control/connection handshakes, durable audit/identity/schema adapters and normal
  host wiring remain required. These libraries do not constitute the instance
  cutover. Native queued provenance and actual receipt replay, known-state migration,
  full verification, independent Source runtimes/artifacts, mTLS and exact release
  upgrade/rollback/recovery proof remain pending.

### Native standalone delegation checkpoint (2026-12-12)

- Native delegation record parsing, an explicitly injected development memory
  ledger and a standalone authority live under Gateway `access/sources/` and are
  exposed by `@bernouy/cms-gateway/source/delegation`. They are not mounted by the native invoker yet.
  The current record carries exact concrete/requested/owner pins, tenant/site,
  approval/selection evidence, actor authorization revision and a host-owned reverse
  credential fingerprint. Only a domain-separated hash of the random bearer is
  retained. Limits are 16 KiB per root, 256 roots per tenant/site, 32 child calls,
  4 MiB accumulated input and a 15-second root deadline (30-second format ceiling).
  Memory/parser/standalone authority controls pass 12 tests; persistent
  Mongo implementation, integration and complete review are still outstanding.
- The standalone proof rechecks root/target grants, exact selected Source origin,
  current actor revision, credential, reports, approval and root lifetime. It rejects
  query-to-command escalation and closed/expired/changed roots. Each local proof
  can consume quota once; separate proofs share the root's atomic counters. Root
  closure during a host grant check is tested before quota consumption. This is
  standalone evidence, not the native delegation cutover or production persistence.
  Wildcard rules cannot escalate queries into commands; explicit sensitivity
  selectors differ from omitted selectors. A failed final issue inspection closes
  its undisclosed root before returning an error.
- Quota review found streamed uploads were bounded by admitted size but did not
  prove their declared Content-Length. The shared pinned Node writer now checks
  exact streamed length through EOF and refuses extra bytes before writing them.
  It rejects non-byte chunks and invalid declared lengths before request emission.
  The focused HTTP suite passes 46 tests. Broader Source/Gateway/SDK acceptance
  passes 685 tests, zero failures, 4,596 assertions, including the seven real Mongo
  controls. All ten static checks and SDK negative type fixtures pass. No blocking
  directory fanout was introduced; Gateway tests now have eight entries (informational).
- Integration must preserve the authenticated Source caller separately from the
  restored browser actor, carry signed origin/root request provenance, prohibit
  recursive tickets and clip every delegated child invocation lease to its root's
  expiry. Schema resolver calls remain ordinary capability invocations and must
  pass delegation policy, user grants and byte/call quotas themselves. Each nested
  call needs a fresh proof under the original Source caller/ticket; it must not
  copy a delegation ticket onto a browser actor or invent implicit resolver grants.
- Root leases must close on failed preparation, errors and ordinary completion;
  binary results retain the root until EOF/error/cancellation with expiry fallback.
  Native reverse-connection/control handshakes and queued provenance remain
  separate pending work. For later transport/mTLS work, review the async socket-pool
  wait after authorization: Node pools are bounded to 16 sockets per authority and
  64 total per HTTP/HTTPS agent, but final authorization currently precedes Node's
  socket allocation. Do not describe that as a zero-race socket-time grant check.

### Native delegation Mongo checkpoint (2026-12-12)

- `@bernouy/cms-gateway/source/delegation/mongo` exposes an explicitly scoped
  `MongoSourceDelegationStore`. Its `cms_source_delegations` collection is separate
  from predecessor leases. One CMS/site bucket holds at most 256 immutable roots,
  each capped at 16 KiB canonical JSON. Root admission and call/byte consumption are
  atomic under concurrent requests; wrong scopes refuse before database access.
  The bucket is bounded to 4 MiB of known canonical data plus metadata. Unknown
  stored fields are excluded from client projections. TTL only cleans buckets;
  domain timestamps independently reject expired/future roots. Expired entries can
  be reclaimed and absent ephemeral buckets can be created with complete v1 data.
- Header projection validates mandatory format, scope, revision, counts, numeric
  types, dates, unique ticket hashes, canonical byte bounds and counters. It returns
  one small matching header and an aggregate live count. Malformed persisted state
  fails without normalizing or backfilling it. Existing header/body/counter corruption
  controls verify that refused get/create/consume/close operations leave state intact.
- One existing root read performs two queries: bounded header metadata followed by
  its projected canonical body. A missing root needs one query. A domain-separated
  immutable record digest binds body to header without fencing unrelated mutable
  counter revisions; a real Mongo interleaving proves quota updates do not cause
  read retry/starvation. One bounded body hash is computed per loaded record. Root
  creation/consumption/closure ordinarily use one header read and one atomic write;
  initial bucket insertion retries duplicate-key races up to three times.
- Real Mongo tests admit exactly 256 of 260 simultaneous roots, exactly 32 of 64
  concurrent call consumptions and four 1 MiB inputs under a 4 MiB budget. They
  prove restart/reconstruction, independent CMS scopes, closure, expiry, malformed
  fields and decimal counters, oversized bodies, wrong body digests and projected
  loaded volume while ignoring two unrelated 4 MiB stored fields. Header validation
  does bounded server-side work over the bucket; these are query/volume bounds,
  not latency/CPU throughput measurements.
- The affected Source/Gateway/SDK suite passes 690 tests, zero failures, 4,679
  assertions, including 12 real Mongo controls. All ten static checks pass. The
  cohesive Mongo adapter remains 161 lines after its read/write lifecycle checks;
  no blocking fanout is introduced.
- The native invoker still refuses browser delegation tickets until the next
  integration checkpoint. No production host is switched by adding this adapter.
  Root/child lease lifetimes, authenticated provenance, nested schema policy/quota
  checks, stream closure and actual HTTP integration remain to be implemented and
  tested. All previously recorded host/migration/runtime/mTLS/release gates remain.

### Native delegated invocation checkpoint (2026-12-13)

- `SourceCapabilityGateway` now consumes an optional, explicitly supplied native
  delegation authority. Authenticated Source callers retain their exact origin
  while the authority restores the original CMS browser actor. The target's own
  current user grants, installation and selection fences still run. Prepared proof
  targets/origins must match the normal route; mutable host-returned proof/lease data
  and methods are captured before further awaits. Missing authority still refuses.
- Browser roots issue a local lease after input/identity preparation and before
  command audit. Only ticket/expiry enter native signed claims. The final dispatch
  fence verifies a root lease or consumes a child proof's shared call/input budget.
  Unknown binary lengths reserve their admitted maximum; known lengths are enforced
  exactly by the Node writer. Child invocation expiry is clipped to the root's
  deadline under the invocation protocol's existing clock-skew policy. Delegated
  children receive signed original Source/root-request provenance, no onward ticket,
  and a fresh user alias for the target's stable authority realm.
- Nested input/output schema invocations restore the original authenticated Source
  caller/ticket for each fresh proof; tickets are never copied onto browser actors.
  Resolver queries have their own policy/grant and quota checks. A valid typed DTO
  journey consumes three calls (input resolver, business query, output resolver);
  denying its sensitive resolver refuses before any target business execution or
  quota consumption. No implicit resolver grant is added.
- Root leases close after ordinary completion, preparation/audit/transport failures
  and errors. Binary roots stay live until EOF/error/cancellation. Readers release
  before ledger cleanup; cleanup is idempotent and waits at most one second, with
  persisted short expiry as the outage/restart fallback. Tests exercise stalled
  cancellation and an unresponsive host close hook. A failed durable command start
  closes its undisclosed root without dispatch. Delegated command audits retain the
  authenticated Source origin and original browser request alongside the actor.
- Two independent `createSource` receivers serve actual signed HTTP calls through
  the native route/transport/invoker. Distinct remote audiences, credentials and
  authority realms produce different aliases while preserving the original Source
  provenance and root request. Both explicit memory and real Mongo ledgers pass;
  the latter proves durable authority and root closure through the HTTP journey.
  This journey's Source-to-Gateway return call is a fixture-owned authenticated
  in-process adapter; native public return-channel/control wiring is still pending.
- The affected Source/Gateway/SDK, installation and integration suite passes 700
  tests, zero failures and 4,765 assertions. All ten static checks and SDK positive
  and negative type fixtures pass. Ordinary invocation without delegation retains
  the preceding 11-read warm Mongo bound. Delegated calls intentionally perform
  fresh ledger, actor, credential and route fences; no latency/CPU claim is made.
  The new core delegation directory has eight cohesive entries at its parent;
  its informational fanout and the 152-line schema journey remain reviewed advice.
- Native host control/report/return-channel authentication, normal aggregate host
  conversion and durable audit/identity/schema adapters remain required. The normal
  executable cluster is not switched by this checkpoint. Serialized queued native
  provenance, Source-machine durable principal identity, known migration, complete
  verification, independent runtime/build/publish paths, mTLS and exact release
  upgrade/rollback/recovery journeys remain outstanding.

### Native durable principal checkpoint (2026-12-13)

- Synchronous command receipt IDs retain their exact v1 hash domain, authority,
  instance/site and declaring capability coordinates. Inherited calls keep sharing
  a receipt across requested aliases. Browser principal fingerprints remain exact,
  so adding verified native provenance reuses a completed predecessor browser
  receipt without resending the command or rewriting the receipt.
- Native machine and delegated-browser fingerprints additionally contain their
  stable originating Source ID. Two Sources sharing the same opaque installation
  ID cannot replay each other's receipt. Caller release/digest and credential
  rotation do not change this principal. Ambiguous predecessor machine receipts
  conflict under the same receipt ID; they never create a new receipt or rerun an
  effect. Their explicit offline migration/refusal policy remains a cutover gate.
- Queued operation deduplication retains existing keys and input hashes and now
  compares stable caller ownership before returning an existing operation. Native
  provenance/context scope, actor and requested API inconsistencies refuse before
  receipt IO. Existing browser ownership survives native adoption; another user,
  Source or CMS instance cannot borrow it. Rejected duplicates leave records intact.
- The affected Source/Gateway/SDK, native installation, HTTP/Mongo integration,
  aggregate surface and keyed runtime suite passes 1,008 tests, zero failures and
  21,403 assertions. One existing opt-in authoring browser journey is skipped in
  this command; it is not claimed as exercised. All ten static checks pass. Nine
  new tests cover native ownership and predecessor receipt behavior, including
  inherited aliases and refusal before IO. The shared helper adds no storage or
  network operations: native calls parse at most 8 KiB of provenance per principal
  comparison. Queue comparisons run before one unchanged create-or-get and once
  on its returned record; no mutable authority cache is added.
- The operation executor remains a cohesive 178-line lifecycle owner. Its size
  advisory is reviewed, with no blocking fanout introduced. Persisted provenance
  already survives the surface context snapshot, but native recovered-worker
  authorization and removal of transient delegation tickets from durable intent
  still require the next checkpoint. No production host or upgrade is implied.

### Native recovered operation checkpoint (2026-12-13)

- Native operation mounting now requires an explicit `authorizeRecoveredOperation`
  host callback. The SDK and surface retain verified Source intent and selected
  binding evidence, removing native/private onward delegation bearers before queue
  persistence. No original HTTP request, signature or transient ticket authorizes
  later recovery.
- Recovered workers capture one bounded, immutable JSON input/context snapshot,
  preserving their live abort signal. Input is bounded to 64 MiB/depth 64 and
  context to 512 KiB/depth 64. Preparation and execution use the same frozen input.
  Current code-owned scope, Source/requested pins, capability/binding, actor mirrors
  and current installation approval are verified before host grants. The checks run
  at preparation and after the domain guard, immediately before business execution.
  Revocation during either a guard or asynchronous host authorization refuses.
- Explicit persisted-intent verifier methods ignore only transport expiry and
  reject future issuance. Live HTTP token and receiver paths still reject expired
  leases. These methods are not authentication or grants. Changed approvals,
  unknown predecessor intent and ambiguous machine provenance refuse; an explicit
  reviewed migration must convert known pending work. Native runtime composition
  still needs real current actor/origin grant implementations.
- The real Mongo journey persists an operation through native signed receiver
  admission, reconstructs the Mongo queue adapter and SDK receiver/worker, advances
  beyond the wire lease, recovers one effect and replays its existing operation ID.
  The stored record contains no onward bearer or authorization header. Foreign-site
  reads and revoked user retries refuse. Memory controls cover callback capture,
  revoked actors/approvals, authority changes during guards/host awaits, corrupted
  scope/pins/bindings and transient-bearing intent before installation IO.
- The affected suite passes 1,018 tests, zero failures and 21,505 assertions; the
  existing opt-in authoring browser journey remains skipped by this command. All
  ten static checks pass. Successful native recovery adds two bounded installation
  body reads/hashes and two metadata fences, plus two fresh host grant checks; no
  catalogue or asset reads are introduced. Ordinary live invocation retains its
  preceding IO bounds. This is operation-adapter/receiver reconstruction evidence,
  not the still-required cluster upgrade, crash and deployment proof.
- Native report/control/return-channel authentication, normal aggregate host
  conversion, native persistent grant/audit/schema adapters, explicit migration,
  complete verification, independent runtime/build/publish paths and mTLS remain.

### Native Gateway HTTP ingress checkpoint (2026-12-13)

- `createSourceHttpHandler` in `@bernouy/cms-gateway/source/http` resolves current
  native Source bindings under one explicit CMS/site. The host supplies authenticated
  actors, including anonymous callers; identity headers grant nothing. Host-returned
  identity is captured before route IO. Source return callers must supply the exact
  requested version/digest as an expectation, independently of their authentication.
  Only authenticated Sources may submit a delegation ticket.
- The adapter preauthorizes before reading a body, then invokes through ordinary
  current Source selection, approval, actor/origin, grant and dispatch fences. The
  target pin prevents a body-read race from selecting another installation. Invalid
  JSON/unknown or duplicate fields, revoked approval during input reads and invalid
  binary framing refuse before command audit or effects. Native JSON preparation
  has a configurable 1..120,000 ms total deadline, default 15 seconds. Binary bodies
  retain their streaming transport lifecycle and admitted bounds.
- Shared bound-input decoding and result serialization now live in dedicated HTTP
  route/response modules; the predecessor handler shrinks from 413 to 165 lines.
  JSON request readers reuse the bounded abort-aware reader and release locks on
  EOF, malformed JSON, overflow, abort and media-type refusal. Cancellation hooks
  cannot hold completion open. Shared readers reject non-byte chunks. HEAD cancels
  unwanted result streams safely; strict decimal binary lengths refuse malformed
  framing. Existing predecessor callers retain their response protocol.
- The delegation journey now uses three actual HTTP servers: browser to Gateway,
  Gateway to Source, Source back to Gateway, and Gateway to another Source. Both
  memory and real Mongo delegation ledgers pass with independent Source credentials,
  remote audiences and user aliases, preserved origin/root request and no onward
  child ticket. Its test-owned authentication map is not production pairing or a
  current-credential implementation; native production host wiring remains required.
- A real Mongo warm ingress query performs 23 reads (10 selection metadata and 13
  installation reads, including three projected bodies), versus 11 for direct native
  core invocation. The additional 12 reads come from inbound route resolution and
  pre-body authorization; no Source/asset/predecessor catalogue or selection body
  is hydrated. This explicit correctness-first bound is not a latency or throughput
  claim. Production performance budgets and possible fence coalescing remain to be
  evaluated with the mounted native host; mutable grants are not cached.
- The affected suite passes 1,030 tests, zero failures and 21,605 assertions. One
  existing opt-in authoring browser journey remains skipped by this command. All
  ten static checks pass. The 165-line predecessor call handler, 170-line three-server
  fixture and 159-line Mongo lifecycle are cohesive reviewed size advisories. An
  existing 221-line logical handler changes only its shared serializer import; no
  blocking fanout is introduced.
- Normal aggregate host/control/report/pairing/return-client conversion, native
  persistent grant/audit/schema adapters and the explicit predecessor migration
  remain. Performance catalogue fixtures still depend on the predecessor multi-API
  model and must move with real native Installations APIs, rather than disguising
  old publication payloads. Complete verification, actual cluster upgrade and
  recovery, independent runtimes/build/publication and mTLS remain acceptance gates.

### Native encrypted return-channel checkpoint (2026-12-13)

- `SourceReturnConnections` in `@bernouy/cms-gateway/source/connections` binds one
  code-owned Source pin, CMS instance/site and remote account/runtime. Scoped
  installation keys include all stable identity coordinates and exclude release
  versions. Identical opaque installation IDs cannot collide across those realms.
  Active reads require the exact code-owned Source pin; release changes require
  explicit higher-generation configuration under the same key.
- Private state uses `ulvia-source-return/v1`, closed canonical JSON, an 8 KiB
  bound and explicit HTTPS/local/private-origin policy. Generation CAS permits exact
  retries, rejects stale/different same-generation credentials and stops after four
  attempts. Terminal revocation persists a higher-generation tombstone without a
  token. This is a trusted host mutation port, not an authenticated public capability
  or a credential registration grant. A reviewed pairing workflow must own calls.
- The optional `./source/connections/mongo` adapter stores mandatory versioned
  envelopes in `cms_source_return_connections`, separate from predecessor data.
  Fixed owner realms and scoped per-key envelope encryption bind account, tenant,
  Source and installation. Metadata/body pins, canonical plaintext hashes, numeric
  types, ciphertext/IV sizes and full decrypted owner/key validation refuse corruption
  without repair. Invalid inputs and foreign plaintext refuse before Mongo. Missing
  DEKs refuse without creating replacement keys, even on a stale absent-CAS attempt.
- Warm reads use one metadata projection and one bounded encrypted body read;
  absent reads use one projection and create no DEK. Body reads retry at most three
  times on actual revision changes. An uncontended configuration replacement uses
  four reads and one atomic write, plus encryption-key resolution when cold. Reads
  ignore unrelated 4 MiB top-level and nested fields and retain only an 8 KiB
  plaintext plus its bounded envelope. A real interleaving proves rotation between
  projected reads retries against the new record rather than returning stale data.
- Fourteen focused controls, including six real Mongo tests, cover reconstruction
  of storage/crypto, concurrent creation/rotation, terminal revocation, realm
  isolation, malformed/oversized/tampered records, ciphertext swaps, missing keys,
  fresh IO counts and mutable input/port capture. The affected suite passes 1,044
  tests, zero failures and 21,827 assertions; one existing opt-in authoring browser
  journey is skipped. All ten static checks and frozen offline dependency install
  pass. The only lockfile change declares the existing workspace crypto dependency.
- No production pairing/report/control endpoint or Source return client is mounted
  by this checkpoint. The normal host conversion, explicit migration, independent
  runtime/build/publication and mTLS gates remain open.

### Full verification attempt after native ingress (2026-12-13)

- A full `bun run verify` attempt began at committed checkpoint `ca4d6d427`, before
  the subsequently added return-channel work. Its ten initial static checks passed.
  The ordinary suite reported 5,309 passing and 219 skipped tests, with one module
  import error: the Repository website Docker journey still imports `sampleContract`
  after its publication fixture became `sampleSource`. This task-owned caller must
  be converted and its actual journey rerun; an opt-in skip must not hide import
  errors.
- Native migration tests reported 43 passing and six failing controls. All six
  remain blocked by `SYSTEM_MIGRATION_DOMAIN_CHANGED:ulvia/cms.authoring`; the known
  predecessor recipe still needs the actual Source-only semantic transition. The
  existing guard is retained. Performance typechecking then fails on two old
  publication fixtures still using `contract` and `provider-manifest` kinds.
- This run is failed evidence. It does not validate the current unmounted client
  work, the complete browser/TLS journeys or an exact candidate release upgrade.
  No versioned publication or production deployment has been performed.

### Repository ownership refusal in the actual image journey (2026-12-13)

- Commit `afbc0c8a0` converts the website fixture to publish a Source. Locally built
  Edge and Provider images `0.1.0-source-website-afbc0c8a0` reach the actual account,
  PAT and namespace workflow, then fail: deleting a namespace owner returns 503
  instead of the declared 409 `PROTECTED_USER` (67 assertions, one failed journey).
- The runtime ownership adapter now translates only Repository `REJECTED` into
  the Access business error. Technical storage failures remain private failures.
  The existing exclusive ownership fence covers deletion; no extra reads are added.
  Tests verify method capture, the held fence, zero mutations on refusal, and the
  admitted HTTP response with membership, credentials, PATs and sessions unchanged.
- All ten static checks pass. The focused Auth/runtime/Access suite passes 34 tests
  and 208 assertions. An initial run overlapped bootstrap regeneration from `check`
  and failed on a disappearing generated Source; the sequential rerun passes.
  Rebuilt-image acceptance is still required; this is not full migration evidence.

- Rebuilt images at `b576055ab`, tagged `0.1.0-source-website-b576055ab`, pass the
  actual Repository website journey: one test, 93 assertions, 115.48 seconds.
  This includes ordinary publication accounts, Source publication, foreign-instance
  credential refusals, protected namespace ownership, persisted authored Pages and
  account/PAT retention after Provider restart. Images remain local; this is fresh
  installation/restart acceptance, not predecessor upgrade or rollback proof.

### Native Source return client (2026-12-13)

- `createSourceGatewayClient` in `@bernouy/cms-gateway/source/node` binds a verified
  target Source and exact ancestors once, without private execution projections or
  fabricated Provider coordinates. Per-call authority must explicitly be `source`
  or `delegated`. Input, idempotency keys and application metadata are captured
  before credential IO. Expired delegations never fall back to machine authority.
- Every dispatch reads its scoped channel before DNS and again after DNS. Rotation,
  revocation, realm corruption and changed origins refuse before sending. The
  approved logical Host/SNI stays independent of the pinned checked IP. Mixed or
  excessive DNS results, redirects and normalized paths escaping the exact Source
  route refuse. API version/digest headers are expectations, not caller identity.
- The client separates Gateway failures, declared destination errors and invalid
  or uncertain transport outcomes. It retains server-issued request IDs and never
  automatically retries. Dispatched commands with lost/invalid outcomes remain
  unknown. Bounded shared JSON/binary decoding, exact lengths, HEAD metadata,
  stream lock release, late-response cleanup and stalled cancellation are retained.
  Error bodies use a bounded single read and replay, without a cloned stream tee.
  Dynamic fields receive structural envelope checks; complete materialization and
  seals remain Gateway responsibilities.
- Warm client work adds two fresh connection-port reads, one DNS resolution and
  one HTTP dispatch; it performs no catalogue reads/hashes after creation. Its
  optional encrypted Mongo channel adapter retains the separately measured bounded
  header/body reads. The existing final-check-to-Node-pool race remains; socket-time
  authority and mTLS pool realm isolation are not claimed by this checkpoint.
- Twenty focused controls include the real three-server Gateway/Source delegation
  journey, now using this client instead of manual return `fetch`. The affected
  suite passes 1,064 tests and 21,934 assertions with actual Mongo delegation and
  return-channel controls; one existing opt-in authoring browser journey is skipped.
  All ten static checks pass. The 184-line three-server fixture stays cohesive:
  splitting its shared authority and listener lifetime would obscure the journey.
- Production report/control/pairing and normal runtime mounting remain open, along
  with explicit predecessor migration, independent runtime/build/publication and
  mTLS. This client and these local journeys do not establish full cluster cutover.

### Direct native SDK execution plans (2026-12-13)

- Standalone compilation links captured code directly to `ResolvedSource` and
  complete exact native ancestry. It checks code identity, coverage, events,
  behavior, dependencies and delegation without admitting a synthetic Contract
  release or Provider manifest. The authored connection type now derives from
  `SourceConnection`, independently of `ProviderDefinition`.
- Standalone artifacts carry exact Source pins, without a second `apiDigest`.
  Readers reject that removed field. Native loading verifies all Source metadata
  in ancestor order, matches exact captured support and policy, and does not compile
  Zod or inspect authored assets. The generated aggregate artifact uses the same
  Source-only claim shape; its temporary explicit adapter derives private execution
  witnesses. Normal aggregate mounting remains unconverted.
- Shared registration/receiver code now accepts capability plans and admitted
  native routes directly. Native inherited aliases retain their exact versions and
  declaring owners; operation registrations carry native Source digests. Existing
  v1 execution/receipt labels remain unchanged. The shared executor still has
  predecessor type names internally; removing synthetic publications does not
  assert that all retained aggregate APIs or serialized labels have been removed.
- Focused evidence verifies three inheritance levels through loading and signed
  execution, wrong code identities before any hashing/service projection, route
  overlap refusal, immutable support claims and unchanged durable authorization
  fences. A plain two-capability Source performs one metadata hash when compiling,
  zero when creating its artifact, one when loading, and zero when mounting;
  mounting performs no installation IO or business execution.
- The first broad run correctly refused stale generated artifacts retaining
  `apiDigest`; bootstrap regeneration is required for this code change. A later
  broad run had only a new test's outdated error wording, corrected to the actual
  earlier admission refusal. Final regenerated acceptance is recorded below.
- Final regenerated acceptance passes 1,069 tests, zero failures and 21,974
  assertions across 333 files, including real Mongo and signed HTTP journeys.
  One existing opt-in authoring browser journey is skipped. All ten static checks
  pass. Shared registration/registry files remain cohesive at 161/172 lines; no
  new file crosses the 180-line review threshold. This does not replace full
  candidate-image upgrade, recovery, rollback or mTLS acceptance.

### Native official inventory and single-Source mounting (2026-12-13)

- SDK `compileSources`/`loadSources` share one verified metadata inventory with
  separate opaque builds. `createSourceInventoryArtifact` verifies its code-owned
  inventory brand. Duplicate executable coordinates, missing/reordered support and
  mismatched policy refuse before service projection. A two-Source control measures
  two metadata hashes at compilation/loading, none at artifact creation, and no
  factory projection until one selected Source mounts.
- Official descriptions now compile natively from the existing typed factory
  inventory. All 21 canonical Source publications are byte-identical to the prior
  assembly; all 19 executable claims retain their exact Source pins. The CLI
  bootstrap emits the native inventory artifact with complete per-Source policies.
  The temporary host description still supplies shared code-owned connection
  settings; removing that configuration and the remaining feature type names is
  separate from removing synthetic publication admission.
- `@bernouy/ulvia-provider/sources` loads that shipped native inventory and mounts
  one exact approved code pin through the native SDK. Content can mount without
  initializing Access, Secrets, Authoring or the other Sources. Host authority,
  adapter methods, official failure presentation and the cluster-log CMS exclusion
  remain explicit. Unknown pins and templates have no execution claim.
- The empty-directory bundled-loader journey passes without documentation/assets
  or Zod compiler dependencies. Its child process measures exactly 21 Source hashes
  for 21 descriptions and 19 executable builds, with no synthetic publication
  hashing. The Content test creates a Page through native signed calls, refuses
  foreign scope before authority IO, isolates two CMS credentials/data stores and
  retains denial policy captured before asynchronous loading.
- The ordinary aggregate host remains on its explicit adapter. It validates the
  complete native inventory first, then reconstructs its private v1 per-feature
  execution policies. It owns no additional public publications. These tests do
  not claim that normal instance storage, deployment, report/pairing or transport
  control has switched, or that Content already has an independent image/process.
- All ten static checks pass. The affected suite passes 1,075 tests and 22,082
  assertions across 337 files, including Mongo/HTTP journeys; one existing opt-in
  authoring browser journey is skipped. Another 57 CLI Repository/bootstrap/release
  tests pass with 376 assertions. The package-local test fixture avoids importing
  another package's test source through its TypeScript project boundary.
- Initial static findings (a nine-entry directory, stale build import and an
  out-of-package test fixture) were resolved. Legacy compilation moved into its
  explicit compatibility responsibility; no structural error remains. Candidate
  image validation, native upgrade/recovery and the remaining runtime gates remain
  required before release or production use.

### Native Installations and instance startup (2026-12-13)

- Fresh provisioning admits the bundled Sources under the instance transition
  lease. Each local installation gets its own runtime identity and directional
  keys. An interrupted attempt reuses committed keys. Forms is available but
  unselected until the administrator reviews and replaces the selection.
- The retention reader and ordinary instance host require a complete transition,
  the native selection head and exact local approvals. A missing head requires
  explicit migration, even if predecessor data still exists. Startup never
  reconstructs the missing head. The cold Mongo test also removes the old
  selection, installation and manifest records and reopens without recreating
  them.
- Edge binds the request to a tenant lease. The shared server currently runs
  the Source Gateway for browser calls, queries, mutations and discovery.
  The Gateway checks the selected target, actor and grants. An identical
  heartbeat permits one bounded recheck. Authority changes, key revocation
  and a second concurrent change still refuse the operation.
- Registry enablement and collection initialization use the reviewed Source
  state. The repository configuration readback checks the new route, actor,
  authorization revision, target and saved settings without replaying the
  command.
- Evidence lives in `tests/integration/gateway/source-startup/` and
  `packages/platform/gateway/tests/{access/sources/credentials,invocation/sources}/`.
  The tests cover cold opening, interrupted provisioning, Registry recovery,
  browser access, installation isolation and key rotation.
- The private v1 system plan still contains API and host witnesses. The shared
  runtime retains aggregate management code and the Installations definition
  still includes older operations. The native startup path does not require
  those historical Mongo records. Independent runtimes, moving Gateway execution
  into Edge and removal of the older surface are separate milestones.
