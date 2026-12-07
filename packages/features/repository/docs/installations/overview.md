# Installations

Selected contracts, approved Providers, installed collections, upgrades and operation tracking.

## Before using this contract

For an introduction to Ulvia concepts, documentation discovery and verification, read [Working with Ulvia](working-with-ulvia.md).

Use the exact contract selected on the site. Discover the available tool schemas before calling capabilities; a documentation link does not grant execution rights. Capabilities without an MCP binding are not MCP tools. Inherited capabilities retain their declaring contract and exact parent release.

## Select an optional contract

Use `list-provider-installations` to inspect ready candidates and their exact
selection references. Call `select-contract` with `installationId`, `contractId`,
`version` and `digest`. The Provider account must be approved and enabled, the
release must be imported and reported ready, and the complete dependency graph
must validate. The operation retains unrelated selections and replaces overlapping
contract lineage. It does not connect a Provider, import a release or configure
its service. Protected system selections remain protected.

For example, explicitly select an offered Forms implementation to enable its APIs;
its required Emailer capability must already be selected. An offered contract is
not automatically selected. Refresh MCP discovery after selection. On a concurrent
revision refusal, reread current candidates before retrying. Refused changes leave
selections unchanged.

## Capabilities

- `repository.search`: Discover reusable resources in configured repositories before installation.
- `repository.get`: Inspect verified public metadata, Blocs and examples from one exact release. See [Repository discovery](repository-discovery.md).

- `documentation.search`: Search selected contracts and their exact ancestors using natural language or capability names; inspect the returned retrieval mode.
- `documentation.get`: Read an exact document reference from search results or tool metadata, following continuation offsets when present.
- `gateway.route.snapshot`: Edge control connection only. Read the current selected route with exact immutable definition references; mutable installation state is always returned.
- `gateway.mcp.resolve`: Edge control connection only. Resolve one MCP tool in a supplied selected-contract catalogue after checking all tool identities and exact parent contracts. This lookup grants no execution authority; invoke through the Gateway.
- `gateway.audit.append`: Edge control connection only. Persist one immutable Gateway command audit event.
- `apply-collection-upgrade`: Apply one current reviewed release-switch plan. Page documents are never transformed.
- `apply-contract-upgrade`: Atomically apply a current reviewed selection and grant plan without editing site content.
- `approve-provider-connection`: approve provider connection
- `gateway.delegation.close`: Control authority only: close a bounded invocation delegation.
- `import-provider-manifest`: import provider manifest
- `install-collection`: install-collection
- `gateway.delegation.issue`: Control authority only: issue a bounded invocation delegation.
- `gateway.invocation.issue`: Edge control connection only. Issue one short-lived provider invocation token for the current selected route.
- `pair-provider-connection`: Pair or rotate one approved Provider connection. Outgoing capabilities are derived from its approved manifest requirements.
- `gateway.dispatch.prepare`: Edge control connection only. Resolve the provider identity, issue an optional root delegation and sign one invocation after live authority revalidation.
- `gateway.provider.prepare`: Authenticate one opaque Provider credential and prepare its exact machine invocation through the instance authority. Business dispatch remains separate.
- `preview-provider-connection`: preview provider connection
- `gateway.identity.resolve`: Edge control connection only. Resolve or create the stable provider-scoped alias for one CMS subject.
- `gateway.provider.resolve`: gateway provider resolve
- `resume-collection-upgrade`: Resolve a pending release switch using its original pins after an interrupted commit.
- `resume-contract-upgrade`: Resume one durable site contract release switch.
- `set-provider-status`: Enable, disable or terminally revoke one provider installation with revision control.
- `update-collection-configuration`: update-collection-configuration
- `gateway.provider.authorize`: gateway provider authorize
- `gateway.delegation.check`: Control authority only: check a bounded invocation delegation.
- `capabilities.describe`: Read the selected public capability access metadata for one contract, without Provider origins, credentials or business data.
- `get-collection-installation`: get-collection-installation
- `get-collection-upgrade`: Read the status of one exact release-switch intent.
- `get-contract-upgrade`: Read the state of one site contract release switch.
- `gateway.route.get`: Edge control connection only. Return the complete selected Gateway route snapshot for one contract.
- `get-operation`: get-operation
- `get-provider-access`: get provider access
- `get-provider-installation`: Read one provider installation, its observed implementations and its selected contracts.
- `get-site-upgrade-status`: Read the active site release-switch intent and its maintenance fence.
- `list-available-collections`: list-available-collections
- `list-available-providers`: list available providers
- `list-collection-installations`: list-collection-installations
- `list-operations`: list-operations
- `list-provider-installations`: List approved provider installations and their selectable contract routes.
- `list-site-usage`: Read a bounded site usage inventory with catalogue and runtime scopes, resource locations and capability consumers. The cursor pins an exact inventory digest and becomes invalid after any analysed revision changes.
- `plan-collection-upgrade`: Analyse exact collection targets and current site usage without rewriting any content. Incomplete or blocked plans cannot be applied.
- `plan-contract-upgrade`: Review exact site contract selections and capability grants against actual consumers and currently served releases. An optional single selection is merged with the current graph; full selections support coordinated changes.

## Errors and recovery

Branch on the declared error code. `error.output.message` explains a refusal in the language supported by the Provider; never parse translated copy to decide whether a retry is safe. Check the selected schema and retryability. After a revision conflict, reread current state and review changes before retrying. A transport failure may leave a mutation outcome unknown; inspect current state before repeating a non-idempotent command.

## Verify the result

Read back the affected resource using its owning contract, verify the requested state and inspect asynchronous operation details when a handle was returned. Report any checks that could not be performed. Diagnostic journal records help explain failures but are not durable business audit or proof of visual quality.


## Large collection resource catalogues

Installations 1.4 adds `install-collections`, `list-installed-collections`,
`get-collection-details` and `configure-collection`, supporting
up to 8,192 texts and theme tokens per collection. They share the existing site,
revision, exact-release and browser-risk approval checks. The retained
`install-collection` and `update-collection-configuration` APIs refuse results exceeding their original 4,096-resource
count bounds before changing installation state. Existing reads retain their
original output schemas; use the newer detail operation for larger catalogues.
Content 1.1 adds `localization.texts.read` and `theme.read` for catalogues up to
8,192 entries with the same administrator authorization and filtering semantics.

The `gateway.schemas.seal` capability belongs to the trusted Edge control channel. Ordinary administrator and Provider invocations do not grant its control authority. It confirms one validated resolver descriptor against an exact current target and actor; `SCHEMA_VERSION_CONFLICT` means the resource schema changed without a new version. Source identity comes from the selected installation, never from schema payload fields.

## Installation refusals and operation discovery

`install-collection` and `install-collections` validate the complete proposed
collection graph before changing the installation revision. An `INVALID_INPUT`
refusal may include a `reason`, affected collection/resource identifiers and
version evidence. For `DEPENDENCY_NOT_EXPORTED`, correct the resource import or
use a dependency that explicitly exports it; retrying unchanged input cannot
succeed. `DEPENDENCY_RESOURCE_MISSING` means the target release does not contain
the requested resource. A dependency graph cycle or resource collision also
requires correcting the proposal. Resource errors do not imply an outage.

`REVISION_CONFLICT` denotes a changed installation state. When supplied,
`actualRevision` is the revision observed by that check, not a promise that it
is still current. A final atomic write can conflict without a known actual
revision. Reread the installation state and reassess before retrying. An already
installed collection requires the reviewed upgrade workflow.

`list-operations` and `get-operation` expose collection and contract upgrades.
Find collection publications with Authoring `list-publication-operations` and
read them with `get-publication-operation`. Initialization progress remains
available through `initialization.status`.

## Repository availability

A declared `CORE_UNAVAILABLE` output may include `repositoryFailure`: `reason`
distinguishes HTTP failure, timeout, network failure, caller cancellation and
busy storage; `phase` names the affected read. Optional `status`, `durationMs`
and `origin` provide safe dependency facts. Check the selected schema before
using these fields, and never parse `message`. Safe reads have bounded transient
retries; authorization refusals, malformed metadata and digest mismatches are
not retried. Catalogue cancellation releases its readers without installing or
changing a release. The legacy available-collections query still returns all
eligible historical versions; use the paged discovery capabilities for bounded
interactive exploration.
