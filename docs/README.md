# CmsCore documentation

Start with the task you need to perform. These guides describe repository
sources; deployed instances retain their own exact selected releases. Package
`AGENTS.md` files define implementation rules, and `package.json` export maps
define public imports.

## Use Ulvia

- [Install Ulvia](installation/README.md): prerequisites, Control, shared services,
  public domains, HTTPS, upgrades and backups.
- [Connect an agent — copy this prompt](agents/README.md): install the SDK, choose
  an instance, sign in privately and reuse the correct site profile.
- [First published Page](product/first-published-page.md): current setup-to-publication
  workflow and the boundary of visual authoring.
- [Bloc authoring](blocs/README.md): collections, examples, bindings, texts,
  themes, native video and validation.
- [Files and images](images/README.md): uploads, immutable generations, private
  access and responsive representations.

Agents should discover the connected instance's selected capabilities and read
its versioned guides through the SDK. Feature-package `docs/` sources are compiled
into immutable contract documentation; repository guides explain implementation
and operation. Updating this folder does not update a running instance's releases.

## Develop and operate

- [Development](development/README.md): source startup, commands and verification.
- [Publication](development/publication.md): exact build receipts, native upgrade
  proof, runtime/catalogue phases and npm promotion.
- [Deployment lifecycle](development/deployment-lifecycle.md): desired/applied state,
  maintenance, complete backups, protected upgrades and rollback.
- [Runtime logs](development/runtime-logs.md), [Control monitoring](development/control-monitoring.md)
  and [key rotation](development/key-rotation.md).
- [Storage maintenance](development/content-storage.md) and [Forms](development/forms.md).
- [SDK feature authoring](development/sdk-authoring.md), [SDK releases](development/sdk-releases.md),
  [runtime metadata](development/sdk-runtime.md),
  [Provider HTTP](development/provider-http.md) and [resolved schemas](development/resolved-schemas.md).
- [Security and performance guardrails](development/guardrails.md),
  [workspace tests](../tests/README.md) and [infrastructure](../infra/README.md).

The development index links the remaining focused implementation guides.

## Architecture

- [Workspace architecture](architecture/README.md), [package map](architecture/packages.md)
  and [import boundaries](architecture/imports.md).
- [Sources indépendantes dans Ulvia](architecture/source-server/README.md) (in French)
  covers the proposed replacement for the shared Provider and its acceptance tests.
- [Agent access](architecture/agent-access.md) and
  [contract documentation](architecture/contract-documentation.md).
- [Repository and Gateway flows](providers/README.md), [Provider connections](providers/connections.md)
  and [delegation](providers/delegation.md).
- [Community Repository](architecture/community-repository.md),
  [resource identities](architecture/repository-resources.md),
  [capability lifecycle](architecture/capability-lifecycle.md) and
  [reviewed release upgrades](architecture/release-upgrades.md).
- [Shared hosting](architecture/shared-hosting.md),
  [instance initialization](architecture/provider-instance-initialization.md) and
  [Content delivery](architecture/content-delivery.md).
- [Events and Workflows](architecture/events-workflows.md),
  [email templates](architecture/email-templates.md) and
  [observability](architecture/observability.md).
- [Edge routing](surfaces/edge.md), [Page routes](surfaces/page-routes.md),
  [indexing](surfaces/page-indexing.md) and [authentication](surfaces/access-authentication.md).

## Instance agents

- [Instance agent Sources](architecture/agent-platform/sources.md) documents the mounted capabilities, execution profile and operator scope.
- The [architecture proposal](architecture/agent-platform/README.md) records the initial 81-capability target and later design decisions.

## Historical evidence

[Retained evidence](quality/README.md) links active incident, benchmark and release
records, plus instructions for retrieving completed reviews from Git. Their counts, commands,
failures and deployment observations apply to the revisions they record.
Use current guides and a fresh verification run to assess current sources.
