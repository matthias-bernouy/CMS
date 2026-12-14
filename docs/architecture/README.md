# Workspace architecture

Reusable CMS packages follow one dependency direction:

```text
runtimes -> surfaces -> features -> platform -> foundation
```

| Layer | Responsibility |
| --- | --- |
| Foundation | Generic utilities with no CMS-domain knowledge. |
| Platform | Contract language, Provider models, Gateway, authoring/client SDKs and Workflow language. |
| Features | CMS domain rules, persistence ports, default implementations and optional HTTP handlers. |
| Surfaces | Injectable HTTP applications; no production adapter selection or environment reads. |
| Runtimes | Environment, concrete adapters, process ownership and listeners. |

A package may skip intermediate layers. Same-layer imports use declared exports;
Platform imports only Platform/Foundation. Non-CMS products may live directly
under `packages/`. The [package map](packages.md) owns the full inventory;
[import rules](imports.md) owns public subpaths, local aliases and adapter/browser
boundaries. Package `AGENTS.md` files specialize implementation rules.

See [Sources](sources.md) for the unified public release model and private execution projections.
See [Sources indépendantes dans Ulvia](source-server/README.md) (in French) for the
proposed Source Server, private Gateway, MongoDB, replicas and per-instance recovery.

## Domain organization

Use domain folders where responsibilities require them. `interfaces/` contains
types/contracts; executable logic belongs in core, implementations, handlers or
surface code. Source layouts and exports are package-owned rather than a universal
scaffold. New environment reads belong in runtimes; the
[architecture policy](../../quality/architecture/repository/repositoryPolicy.ts)
records the limited existing exceptions.

### Content and authoring

Content owns `ContentRepository`, Pages, Blocs, rendering, metadata, indexing and
sitemap snapshots. Collections are immutable Repository resources projected into
Content; they are not a second Page store. File generations and visibility belong
to Files. See [Content delivery](content-delivery.md),
[Bloc authoring](../blocs/README.md) and [Files](../images/README.md).

### Repository and Gateway

Contracts and Provider models/admission are Platform concerns. Repository owns
catalogue mutation, admission workflows, installation/selection changes and
reviewed upgrades. Gateway authorizes live invocation against exact selected
releases, grants and trusted actors. A report, artifact, Page or referrer grants
no authority. See [flows](../providers/README.md), [connections](../providers/connections.md)
and [release upgrades](release-upgrades.md).

Official declarations and executable support come from the single SDK inventory;
[SDK releases](../development/sdk-releases.md) explains generation. Admitting or
publishing a release does not install it or ship an executor.

### Authentication

Access owns accounts, credentials, PATs and opaque sessions. Edge resolves a
request actor through Access and applies validated session effects. Consumers own
message associations; Templates renders and Emailer delivers. See
[authentication](../surfaces/access-authentication.md) and
[email templates](email-templates.md).

## Surface and runtime composition

`cms-edge-server` mounts one shared Edge listener; `ulvia-provider-server` mounts
one Provider listener and composes persistent adapters. The CLI manages their
Compose deployment. Creating a logical instance starts no process. Tenant routing,
control leases and cache coherence are specified by [shared hosting](shared-hosting.md).

Fresh instances contain system APIs and an administrator, with zero Pages and
collections. Registry is enabled explicitly on an ordinary instance. Native setup
may copy a reviewed published recipe into ordinary Pages. See
[initialization](provider-instance-initialization.md). Collection switches,
container replacement and complete backup/restore have separate authority and
recovery rules in [deployment lifecycle](../development/deployment-lifecycle.md).

[Events/Workflows](events-workflows.md), [contract documentation](contract-documentation.md)
and [observability](observability.md) describe their feature boundaries.

## Instance agents

See [Instance agent Sources](agent-platform/sources.md) for the current inventory, private conversations and operator diagnostics.
The [original design](agent-platform/README.md) records the broader proposal.
