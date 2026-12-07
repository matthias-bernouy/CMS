# Agent access through the HTTP SDK

Ulvia agents use `@cyaxis/ulvia-sdk` in their own JavaScript environment. The
package contains human documentation and an agent skill. The Ulvia plugin only
bootstraps that package and skill; Ulvia supplies no remote script executor.

## Connection and credentials

The agent asks for the site's origin when no connection is saved. Browser
onboarding lets the user enter a personal access token outside the conversation.
The local helper saves the profile privately; it never sends the PAT to the model
as a tool result. The ordinary CMS password/session login remains independent.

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
