# Agent access through the HTTP SDK

Ulvia agents use `@cyaxis/ulvia-sdk` in their own JavaScript environment. The
package contains human documentation and an agent skill. The Ulvia plugin only
bootstraps that package and skill; Ulvia supplies no remote script executor.

Use [Connect an agent](../agents/README.md) for the copy-and-paste installation
text and local archive alternative. Repository source describes the current
implementation; package publication and installed instance pins are separate.

## Connection and credentials

The agent confirms the chosen site's origin before reusing its saved profile.
The SDK's Node adapter owns `connectForm()`, its loopback server and its page;
the CLI delegates to that same API. The page offers administrator email/password
sign-in or an existing PAT, without secrets in the conversation. Sign-in explicitly
creates a dedicated 30-day PAT through the ordinary CMS session APIs, closes that
session, validates the PAT and saves only the private profile. It does not introduce
OAuth or persist the password. Failed setup attempts revoke known newly created
tokens when possible; abrupt termination or an uncertain create response can leave
a token until server-side revocation or expiry. Existing user PATs are not revoked.

PATs belong to an account on one instance and inherit its current permissions.
They do not grant administrator access. Every HTTP invocation rechecks the
verified actor and current selected contract. Discovery metadata grants no
execution authority. Credentials must not follow redirects or cross origins.

## Discovery and execution

The Edge exposes `/.cms/client/contracts` and `/.cms/client/capabilities` for
bounded, paginated metadata. The SDK provides `contracts()`, `search()` and
`help(contractId, capabilityId)`. Full schemas are fetched when needed and cached
with bounded entries and expiry; cached metadata grants no invocation authority. Documentation search/read uses the ordinary
Installations capabilities and immutable document references.

`client.call(contractId, capabilityId, input, options)` sends the plain input
through its selected HTTP binding under `/.cms/call/`. The SDK handles admitted
path/query/header mappings, JSON, binary streams and structured HTTP errors.
A keyed command receives its stable `idempotencyKey` in `options`. Commands are
not retried automatically. Scripts can aggregate results, paginate and compose
several calls, but a script does not make separate mutations transactional.

## Retired integrations and exact releases

The product has no MCP adapter, connection grants, OAuth endpoints, tool lookup
capabilities or public MCP package exports. Former endpoints return 404 on the
new runtime. Browser sessions, PATs, the HTTP Gateway and account recovery remain.

Changed official contracts have new release coordinates. Immutable historical
snapshots retain their original bytes and digests. The contract reader can still
verify those archived descriptors; the SDK refuses authoring them and the runtime
support matrix excludes releases containing withdrawn protocols or operations.
No stored consent records or business data are deleted automatically.

This change does not update a running image or repair its persisted selections.
An instance selecting a withdrawn exact release is refused by the new image.
Reprovisioning or an explicit reviewed migration is a separate operator action;
image replacement alone is not a data migration.
