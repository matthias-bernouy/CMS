# Community Repository

## CMS instance composition

A Repository is an explicitly enabled `ulvia/repository` Source on this instance.
Its Edge exposes the admitted API and any explicitly authored Pages; the official Provider implements
Repository operations and owns persistence. Edge, Provider and MongoDB remain
independent processes. Instances without Registry do not expose Registry capabilities.

The Registry Source is generated from `@bernouy/repository/features/repository`.
Domain implementation and validation belong to `@bernouy/repository`; the Provider
runtime chooses its adapters. Authored resources neither mount routes nor connect
to databases.

The Provider image bundles the exact admitted artifacts required for system installation.
A local source supplies those artifacts through the normal provisioning flow,
without a remote Repository. Missing or invalid bundled artifacts fail explicitly.
Restart preserves instance identity, credentials, namespace ownership and edited
Pages. The public catalogue is separate from this technical bootstrap: publishing
resources into it remains an explicit authenticated action.

```sh
ulvia configure --domain control.localhost
ulvia apply
ulvia status
```

Create a logical site through Control's admitted Hosting capabilities; this adds
no Edge or container. Open that site's `/.cms/setup` and choose **A new Repository**
to install Registry. The other
choices select a custom address or `https://repo.ulvia.fr` for this instance.
System bootstrap uses local SDK artifacts; Registry’s public catalogue starts
empty. Provider and Edge image upgrades use the normal `ulvia upgrade` commands.
The installed image pins and database/files credentials persist across restarts.
There is no separate Repository runtime, image, Compose service or signing-key
compatibility protocol. See the [installation guide](../installation/README.md#7-publish-to-a-repository).

## Authentication and ownership

Repository accounts belong to this CMS instance. Access supplies registration,
login, sessions and own-PAT creation/listing/revocation. PAT verification and
Gateway actor resolution are shared with other CMS capabilities. An ordinary
registered account can claim and publish without becoming an administrator.
PATs inherit account permissions; additional PAT scopes are not implemented.

Namespaces reference stable account IDs and have a revision and active/suspended
state. Claims are atomic, ownership is checked server-side, and an account may
own at most 32 namespaces. Transfer requires the current owner, expected revision
and an existing target account. Suspension does not release the name. Account
deletion is refused while it owns namespaces, under the same ownership fence;
refusals leave account credentials and publications unchanged. Startup never
claims or reassigns names, including `ulvia`.

Uploads bind the account, namespace and ownership revision. Every protected stage
checks the verified actor and ownership. Transferred namespaces cannot finalize
an upload opened by the previous owner; revoked PATs fail subsequent protected
requests. Private source snapshots require the same account ownership. Public
namespace metadata does not expose internal account identifiers.

Publication preserves bounded metadata and streamed assets, SHA-256 verification,
admission, evolution rules, immutable coordinates, retry receipts and artifact-last
visibility. Yank metadata changes do not delete immutable bytes. Collection
archive/restore uses separate owner-authorized APIs for a version or an entire
collection, with dependency-checked deletion after a fixed retention window.
See [collection lifecycle](../../packages/features/repository/docs/repository/collection-lifecycle.md).
The filesystem adapters retain their atomic-write and recovery responsibilities;
Mongo stores instance-scoped account ownership. This is a single-replica design,
not distributed storage.

## Contract and clients

`ulvia/repository@2.0.0` declares the registry's public and authenticated
capabilities. Edge mounts selected bindings below `/.cms/call/ulvia/repository`.
Protected operations use `access: "authenticated"` and domain ownership checks.
Installing a contract definition alone does not load an implementation.
The old root `/v1` endpoints and namespace proof headers are not accepted.

`ulvia/cms.authoring@2.2.0` prepares, validates and publishes Sources, collections
and Workflows from a CMS to its configured Repository. The CLI supports the same
three resource kinds. Retired contract and Provider-manifest kinds are refused
by public Registry listing, search, publication, transfers and snapshot APIs.
CMS publishing stores a shared PAT in the authoring contract's encrypted secret
namespace. Its connection is pinned to the configured origin and Repository ID;
configuration returns status only and never the token.

```sh
# Supply a PAT through ULVIA_REPOSITORY_TOKEN or bounded stdin.
ulvia repository login https://repository.example --token-stdin
ulvia namespace claim community
ulvia push source community/community.example@1.0.0
ulvia namespace status community
ulvia repository logout
```

Clients share `RepositoryConnection` and `RemoteRepositoryClient`. Each protected
request verifies the public Repository identity before resolving the token,
refuses redirects, and bounds response size and duration. CLI credentials use a
private `ulvia.client.v1` configuration. Logout/replacement invalidates live
credential resolvers. Logout does not revoke the remote PAT.

## Explicit capability bindings

Current SDK declarations use a nonempty `bindings` array with stable IDs and
explicit HTTP method, path, input mappings and response rules. Multiple HTTP
aliases may expose the same operation. Overlapping HTTP routes fail admission.
Gateway validation still enforces the exact selected input/output/error schemas,
access, retry identity and command audit. Binary responses preserve streaming,
content types and the admitted HTTP status/header rules.

The contract reader retains the closed historical v1 vocabulary to verify
immutable stored releases. Those descriptors provide no executable adapter.
The SDK rejects authoring withdrawn transports, and the runtime excludes their
releases from its executable support matrix. Historical bytes are never rewritten.

## Agent SDK access

Agents discover contracts and capability schemas through the bounded HTTP
catalogue and read exact selected-release documentation on demand. They execute
JavaScript in their own environment using `@cyaxis/ulvia-sdk`, authenticated with
an instance/account-owned PAT. The CLI and plugin use the same SDK. Browser
sessions and account recovery remain ordinary Access capabilities.

See [agent access](agent-access.md) for onboarding, HTTP endpoints, script
composition and the explicit limits of updating an existing instance.

## Filesystem persistence

The reference `repository/filesystem` adapter runs on Bun and targets one shared
local root. Native process leases use an empty exclusive SQLite transaction;
business data is not stored in SQLite. Retaining the lock inode prevents competing
processes from acquiring different locks, and process death releases the lease.
This does not establish safety on multi-replica network storage.

Upload creation resumes an identical account/namespace/revision-bound manifest
through a derived SHA-256 pointer. Cleanup visits at most eight queued sessions
per invocation and persists its position without parsing committed history.
Asset transfers and commits hold the same upload lock; closing waits for pending
maintenance. The source [adapter](../../packages/features/repository/src/repository/filesystem/)
is the implementation reference.

## Limits and next work

Publication metadata uses a raw binary envelope bounded to 40 MiB, canonical
releases remain bounded to 8 MiB, and raw assets to 100 MiB. Other JSON
envelopes use the 20 MiB Gateway budget, allowing escaped source snapshots. Public catalogue pages contain
at most 256 entries; exact artifact reads survive yanking.

Public first-claim naming needs deployment-specific rate limits, storage quotas,
abuse handling and namespace naming policy before unrestricted Internet exposure.
The reference adapter rebuilds full in-memory catalogue indexes and retains
commit receipts and audit records. Storage growth, retention and large-catalogue
indexes need production capacity policy; bounded response pages are not a claim
of constant work over an unlimited repository.

A new Repository starts with system APIs and an administrator, without
collections or Pages. A website can be authored and installed explicitly through
the same generic collection and Content APIs as any other site. Public releases
and personal tokens remain available through the API and CLI independently of a
browser interface. Federation, teams, SSO, additional PAT scopes and multi-replica
storage are outside this work.
Private immutable source snapshots use authenticated bindings below
`/.cms/call/ulvia/repository/v1/source-snapshots`. Writes must match an existing
collection release digest. They remain separate from public downloads.
See [agent authoring](../development/agent-authoring.md) for current compiler and validation boundaries.

## Resource discovery before installation

`QUERY /.cms/call/ulvia/repository/v1/search` is the public `catalogue-search` capability. It searches collection, listed Bloc, contract and Provider manifest metadata. `@bernouy/repository/repository/search` owns ranking orchestration and CMS-side federation; `/repository/search/filesystem` and `/repository/search/http` are explicit adapters. Public exact-release GETs remain the source for inspection and survive yanking.

The Provider host shares its `@bernouy/text-embeddings` multilingual model across
documentation and enabled Registry instances. Its image ships verified files in
`/opt/ulvia/models` and sets `ULVIA_EMBEDDING_MODEL_DIR` for strictly local loading.
Native development without that variable uses the Provider's writable
`.documentation-models` cache. See [model packaging](../../infra/models/README.md).
Search does not wait for corpus preparation; unavailable semantic results report
lexical fallback. The host disposes instance indexes and the shared model during
shutdown. Registry indexes share one bounded derived-vector cache per Provider host. It
retains at most 8,192 entries, each with at most 4,096 finite coordinates and a
128-character key. Keys bind the exact model identity and passage content;
scoped results and corpus revisions remain instance-owned. Closing an instance
keeps reusable public vectors; closing the host clears them. Documentation
vectors retain their existing instance-scoped Mongo storage.

The derived search corpus selects latest non-yanked releases before reading their search metadata and embedding them. This same business corpus is used for preparation and queries; historical exact reads remain available. Identical model/content pairs are embedded once per preparation, including on a cold cache. The search corpus is bounded to 4,096 selected releases, 16,384 rows and 32 MiB of serialized row text. Passage embeddings use the first 4,096 UTF-16 units of each row, while bounded lexical text retains capability identifiers. The index uses exact vector comparisons within this bounded corpus rather than a separate vector database. Eight searches are admitted concurrently per Repository. Metadata indexes rebuild once per changed snapshot and reuse unchanged snapshots after catalogue refresh. Existing filesystem catalogue enumeration still precedes the search release budget; this is not a constant-cost index over unlimited storage.

CMS `ulvia/cms.installations/repository.search` exposes up to fifty candidates per configured source, at most eight sources, with four outgoing requests concurrently. Per-source ranks are fused, identical releases are deduplicated, latest discovered versions are grouped, and same-version digest conflicts retain their source identity. Continuation cursors bind to the query and candidate snapshots. Partial sources and lexical fallback are explicit.

`repository.get` verifies a public exact release and returns bounded JSON continuations, optionally selecting a Bloc or example. It never installs resources or executes code. One CMS discovery service admits eight searches/reads concurrently and retains at most eight verified projections, 16 MiB total, with at most eight pending loads. Keys include source, complete immutable reference and resource selector; failed loads are discarded. Authorization belongs to the normal administrator capability path. Selected-contract documentation search and its instance revision checks remain separate.

Run `bun run packages/features/repository/tests/repository-search/evaluation.ts <cached-model-directory>` for an offline lexical/hybrid relevance sample. It measures a small synthetic corpus, not production retrieval quality.

Discovery uses typed domain failures across adapters: invalid input (422), absent exact resource (404), release mismatch or expired cursor (409), corpus/response budgets (422), and infrastructure unavailability (503). Remote error bodies are bounded to 4 KiB and 100 ms, interpreted only for known codes, and never forwarded as diagnostic text. Search may report failed sources as partial results; a 404 during an exact read remains `NOT_FOUND`.

## Authoring Publication Evidence And Recovery

Collection preparation asks the configured Repository to check publication
history through `publication-check-collection`. The authenticated query holds the
namespace ownership fence and Repository write lock and inspects only the
candidate collection, including yanked releases. It reads at most 256 directory entries and 64 historical
metadata documents (plus one exact-coordinate probe), retains at most 32 MiB of
history, and never hydrates asset bytes. CMS authoring caps candidate metadata at 1 MiB of UTF-8; the native query
string schema allows 1,048,576 UTF-16 code units. Missing service or excess evidence returns explicit
incomplete preflight; the final registry publication remains authoritative.

Evolution errors retain known publication codes across Repository and Provider
boundaries. Remote technical messages are not forwarded; clients reconstruct
known safe guidance from the declared code and bounded resource identity.

Preparations bind their canonical release and retained sources to checked
hashes, a Repository origin/identity and a seven-day expiry. Successful release
publication writes an atomic, synced local receipt before private source
retention. A retry with a receipt completes the sources without rebuilding or
re-uploading; loss of the commit response instead reports an unknown outcome
and exact replay uses the Repository's existing idempotent commit. Current
namespace authority is rechecked on every retry. Preparations are scoped to an
instance; missing or expired preparations never receive an implicit repair.

For a configured connection, preparation adds four bounded HTTP reads: two
Repository identity probes, one owned-namespace inventory and one preflight
query. Previously preparation made no Repository request. No asset bytes are
downloaded for history. A source-completion retry with a retained receipt uses
namespace authorization and the source write, and opens no publication upload.
