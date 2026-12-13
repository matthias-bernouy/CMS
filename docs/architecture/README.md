# Workspace Architecture

CmsCore is a Bun and TypeScript workspace. The root `package.json` declares
five reusable CMS package layers, with dependencies permitted toward lower layers:

```text
runtimes -> surfaces -> features -> platform -> foundation
```

| Layer | Responsibility |
| --- | --- |
| `foundation/` | Generic building blocks without CMS-domain knowledge. |
| `platform/` | Ulvia contracts, Provider models, read ports and generic capability execution. |
| `features/` | CMS domain behavior, persistent catalogues, administrative workflows and optional adapters. |
| `surfaces/` | HTTP applications assembled from injected feature dependencies. |
| `runtimes/` | Executable composition roots that choose adapters, read configuration and start listeners. |

A package can skip intermediate layers. Feature-to-feature imports use declared
package exports. See the [package map](packages.md) and [import rules](imports.md).

Products that are not CMS layers can live directly below `packages/`.
Official contract releases and Provider manifests are generated from SDK feature
definitions. No authored official repository or prefabricated collection ships in
the source tree. The `ulvia-provider` surface exposes admitted official CMS
contracts through the same provider protocol used by every other provider.

The [instance agent platform proposal](agent-platform/README.md) defines the
separate Sandbox, Browser, LLM and Agents contracts. Its status remains proposed;
current executable foundations and readiness gates are recorded in
[agent platform development](../development/agent-platform.md).

## Domain Organization

Features may group `interfaces/`, `core/`, `default-implementation/` and `http/`
under a domain. `exports/` supplies public package entry points. Use a folder
only when its responsibility exists; these are conventions, not a scaffold that
every package must reproduce.

- `interfaces/` describes contracts and types; executable behavior belongs in
  domain logic, implementations or handlers.
- `core/` consumes dependencies through interfaces.
- `default-implementation/` contains concrete implementations.
- `http/` provides mountable handlers or registrars without choosing production
  persistence or network adapters.
- `exports/` corresponds to the subpaths declared in `package.json`.

### Content And Authoring

`content/src/` groups `pages`, `blocs`, `settings`, `theme`,
`application` and `exports`. Its `ContentRepository` is the content
persistence facade; it is distinct from the `@bernouy/repository` package.

The Provider implementing `ulvia/cms.content` composes a read-only `ContentReader`
from its `ContentRepository` and owns the rendering pipeline. Edge invokes
`delivery.resolve-resource`, receiving a native streamed resource rather than
Content projections. Static Page access checks, collection text and asset
substitution, robots and sitemap handling stay behind Content. Edge owns actor
resolution, Gateway authority and final HTTP security/cache policy.
See [public Content delivery](content-delivery.md) and [stable capability lifecycle](capability-lifecycle.md).
File references use the selected `ulvia/cms.files` provider. Sitemap storage is
an independent dependency of the Content Provider runtime.

Every Page has a monotonic concurrency revision used by authoring and
reviewed release-change analysis. This is not user-facing page history. Page publication is
`visible === true`. No visual Page editor or user-facing Page history is bundled.
File visibility and temporary private
access are enforced by the selected Files provider.

Installed collection Blocs, themes and texts are projected
from immutable releases. Explicit release switches use the maintenance fence
documented in [Reviewed Release Upgrades](release-upgrades.md), without rewriting Pages.
Container image upgrades are a separate operation: they replace executable
components, not installed collection releases. A previous-image fallback does
not reverse MongoDB writes. Internal persistence migrations and verified
backup/restore remain operational gaps.

### Repository And Gateway

See [contract documentation](contract-documentation.md) for immutable Markdown,
capability references and instance-scoped hybrid discovery over HTTP.

See [agent access](agent-access.md) for SDK discovery, private PAT onboarding
and the HTTP-only runtime boundary.

`@bernouy/ulvia-contracts` owns immutable contract definitions, admission, bindings
and compatibility. `@bernouy/ulvia-providers` owns manifest admission, execution
models, selection validation and read ports. These Platform packages contain no
business capability implementations or persistent catalogues.

`repository` owns persistent contract/manifest catalogues, installation and
selection mutation workflows, revisioned storage and authored collection admission.
It does not call business capability providers.

`cms-gateway` owns `invocation` and `identity`. It resolves exact
selections, checks readiness and authorization, executes admitted transport
plans, validates results, and supplies provider aliases and streaming transport.
Files providers use generic transforms from `@bernouy/image-processing`.

The production runtime constructs Mongo catalogues and site stores, secret
resolution, network adapters, identity storage and observation refresh. The
Edge receives provider-neutral invocation and native resource delivery.
Fresh instances seed no Pages or collections. Explicit native initialization
can materialize Pages from a separately published collection recipe;
provider connection approval, credential rotation and exact contract selection
are application workflows owned by `repository`. Repository publication is
implemented in the official Provider for explicitly enabled Repository instances. See
[repository and gateway flows](../providers/README.md).
The [community Repository](community-repository.md) adds account-owned namespaces and an admitted HTTP Repository capability contract. Agent access uses the native HTTP SDK.

### Authentication

`auth` groups accounts, local credential proof, persistent opaque sessions,
personal access tokens, one-time tokens, authentication email composition and
account-lifecycle operations. The Provider runtime exposes them through the
required `ulvia/cms.access` contract. Access delegates delivery to the selected
`ulvia/cms.emailer` implementation. The official `ulvia/cms.emailer.smtp`
specialization owns SMTP configuration and stores it inside its isolated
`ulvia/cms.secrets` namespace. The Edge owns no
auth capabilities or auth persistence: it resolves one request actor through
Access and applies validated semantic session effects.

Mongo and SMTP adapters are explicit runtime imports. The generic encrypted
value store remains Foundation infrastructure behind `secrets`.

## Surface And Runtime Composition

The Edge mounts HTTP protocols and forwards Content-owned native resources
through one supplied `Runner`. It never receives a Content repository or renderer.
SEO metadata, structured data, dynamic indexing and sitemap materialization are
owned by `content`. The selected Content implementation produces robots and
sitemap resources through declared delivery capabilities; Edge only mounts
the injected resource handlers on its public URLs.
Whether a Page is public, authenticated or administrative is derived by
statically analyzing its capability requirements; there is no Page surface field or separate
admin/public route namespace. Ulvia Provider mounts the provider report and the
declared HTTP bindings of `ulvia/cms.*` and explicitly enabled `ulvia/repository`.
Neither surface chooses production
databases or storage roots.

Feature definitions own capability schemas, bindings, default execution and domain
error policies. The SDK derives admitted artifacts and registers executors. The
Ulvia Provider surface selects complete implementations, binds injected service
ports and supplies shared HTTP authorization, execution and error presentation.
Actual page, file, collection, upgrade, authentication, provider and theme
operations remain in their feature packages. `ulvia-provider-server` injects
those ports. Each server composition root owns only its concrete adapters;
there is no aggregate instance-runtime package shared by both processes.

`cms-edge-server` and `ulvia-provider-server` each read their own environment,
mount exactly one surface and start one listener. The Edge runtime is
stateless; the Provider runtime selects every persistent adapter. `ulvia-cli`
manages the persistent local container stack; it does not supervise application processes.
Explicit Registry installation selects admitted Registry capabilities implemented in the
Provider and exposed by an independent Edge. Account ownership and publications
use instance-scoped storage; authored releases remain separate publication inputs. New
environment reads belong in runtimes; a fixed
set of existing `process.env.MODE` reads elsewhere is recorded in the
[architecture policy](../../quality/architecture/repository/repositoryPolicy.ts).

See [development](../development/README.md),
[Edge routing](../surfaces/edge.md) and
[responsive images](../images/README.md).

[CMS observability](observability.md) describes instance-scoped journal collection and queries.

See [shared hosting](shared-hosting.md) for Control authority, host routing,
short-lived Edge credentials and the current deployment integration boundary.
