# Workspace Package Map

This inventory follows the package manifests under `packages/`. Public APIs are
the exact exports declared in each `package.json`; package-local `AGENTS.md`
files explain implementation invariants.

## Publication Policy

All workspace packages use the repository MIT license. Foundation, Platform, feature, and
surface packages are publishable libraries unless their manifest explicitly sets
`"private": true`. The CLI source packages `@bernouy/ulvia-cli` and `@bernouy/ulvia-client-cli` stay private;
the release toolchain bundles them into the public `@cyaxis/ulvia` installation
CLI and `@cyaxis/ulvia-sdk` agent distribution without workspace dependencies.

Server composition roots are deployment units rather than reusable packages:
`@bernouy/cms-edge-server` and `@bernouy/ulvia-provider-server` are private.
Official releases are generated from SDK features and explicitly published to CMS
Repository instances. No prefabricated collection corpus is shipped. A package being
publishable describes its intended boundary, not evidence that a release has
already been published to a registry.

## Foundation

| Package | Responsibility |
| --- | --- |
| `@bernouy/binary-media` | Immutable binary snapshots, SHA-256 identities, representation fingerprints and bounded media signature inspection. |
| `@bernouy/blob-store` | Stream-first opaque blob contracts with memory, local-filesystem and S3-compatible adapters. |
| `@bernouy/browser-capture` | Bounded document capture ports, ephemeral artifacts, isolated Playwright execution and private Unix worker transport. |
| `@bernouy/http-runner` | Runner abstractions, Bun HTTP serving, cache, compression, CSP, generic offline error documents and test helpers. |
| `@bernouy/envelope-crypto` | Envelope encryption, KEK/DEK contracts and Mongo DEK storage. |
| `@bernouy/resource-identity` | Bounded qualified resource identities and collision-free CSS-safe ownership prefixes. |
| `@bernouy/rate-limiter` | Fixed-window rate limiting with memory and Mongo implementations. |
| `@bernouy/secret-store` | Secret storage, reference resolution and encrypted Mongo persistence. |
| `@bernouy/image-processing` | Generic image inspection and WebP transforms used by Files provider implementations. |
| `@bernouy/text-search` | Backend-independent BM25, vector similarity, rank fusion, vector preparation/cache and abstract embedding ports. |
| `@bernouy/text-embeddings` | Explicit local E5/ONNX subprocess adapter with native telemetry disabled; owns Transformers.js and its native dependencies. |
| `@bernouy/zip` | Bounded ZIP archive reading and writing without CMS resource semantics. |
| `@bernouy/logging` | Structured diagnostics, bounded attributes, central redaction, Node sinks and test loggers. |

## Platform

| Directory | Package | Responsibility |
| --- | --- | --- |
| `platform/sources` | `@bernouy/ulvia-sources` | Unified Source admission, identity, exact parent pins, hostnames and comparison. |
| `platform/sources` language subpaths | `@bernouy/ulvia-sources/language` | Contract schemas, parsing, validation, admission, bindings, compatibility and release read ports. |
| `platform/sources` execution subpaths | `@bernouy/ulvia-sources/execution` | Manifest admission, Provider execution models, selection validation, readiness and read ports. |
| `platform/gateway` | `@bernouy/cms-gateway` | Authorized generic capability invocation, HTTP transport, Provider SDK, authority, identities and audit. |
| `platform/client` | `@bernouy/ulvia-client` | Browser-safe HTTP discovery/invocation client with injected credentials; distributed as part of `@cyaxis/ulvia-sdk`. |
| `platform/workflow-language` | `@bernouy/ulvia-workflows` | Shared declarative Workflow language, validation and manifest admission. |
| `platform/sdk` | `@bernouy/ulvia-sdk` | Zod-backed feature capabilities, inferred types, default executors, mocks, Markdown scanning, contract generation, Provider assembly and Gateway HTTP receivers. |

Platform depends only on Platform and Foundation. Catalogue publication, installation
approval and selection replacement remain feature-owned. Edge and the official
Provider remain surfaces; documentation search remains a feature.

## Features

| Package | Responsibility |
| --- | --- |
| `@bernouy/documentation` | Selection-bound Markdown retrieval and hybrid lexical/semantic search, with explicit runtime adapters for multilingual embeddings and derived Mongo vectors. |
| `@bernouy/content` | Provider-neutral Pages, routes, Blocs, settings, themes, metadata, structured data, indexing, sitemap snapshots, rendering and generic contribution inputs. |
| `@bernouy/hosting` | Persisted Control authority, instance lifecycle and recoverable provisioning, exclusive domain admission and bounded routing reads; SDK hosting management and explicit memory/Mongo adapters. |
| `@bernouy/monitoring` | Control-authorized installation diagnostics, bounded unsampled HTTP metric batches and process resource read ports. |
| `@bernouy/observability` | Instance-scoped journal validation, bounded collection, query and retention services; explicit memory and Mongo adapters. |
| `@bernouy/files` | SDK feature and default implementation for namespaces, credentials, streaming uploads, immutable files, private signatures and image representations. |
| `@bernouy/repository` | Persistent release catalogues, publication, installation/selection workflows, authored collection admission, content projections, upgrades and build tooling. |
| `@bernouy/secrets` | Credential-scoped secret namespaces, metadata and lifecycle over an injected generic encrypted secret store. |
| `@bernouy/email-templates` | Reusable email drafts, immutable publications and bounded pure rendering; consumers own associations and delivery. |
| `@bernouy/email` (`features/email/base`) | Provider-neutral outbound email delivery interface. |
| `@bernouy/cms-events` | Contract-derived event sources, authorized publication, owner-scoped subscriptions and durable asynchronous delivery; explicit Mongo adapter. |
| `@bernouy/workflows` | Portable Workflow manifests, instance installation, typed immutable plans, administrator-owned triggers and recoverable JSON execution; explicit Mongo adapters. |
| `@bernouy/official-workflows` | Optional SDK-authored Workflow catalogue; no automatic activation. |
| `@bernouy/forms` | Configurable forms, immutable publications, typed retained submissions, dynamic event schemas, durable submission events and payload retention; optional Mongo adapter. |
| `@bernouy/email-smtp` (`features/email/smtp`) | SMTP-specific administration, secret-backed configuration and the official Nodemailer implementation. |
| `@bernouy/auth` | Provider-owned accounts, local credentials, PATs, persistent opaque sessions, account lifecycle and authentication email composition. It exposes no HTTP routes. |

Collections own reusable examples, not live Pages or routes. Fresh instances create system APIs and an administrator without collections
or Pages. Explicit initialization can copy a published recipe's examples into Pages.
Content owns their route registry, rendering, access analysis and sitemap; Edge
forwards native resources. Authored administration Pages use the same Page model
and runtime; none are bundled.
Collection Bloc compilation is available only through the explicit
`@bernouy/repository/collections/build` tooling subpath. Site-owned Bloc
source serialization remains in `content` because it publishes mutable CMS
content rather than an immutable collection release.

Provider invocation and identities belong to Gateway; file and image
semantics belong to Files providers; generic binary inspection, encrypted value
storage and image processing belong to Foundation.
Declarative reads use `cms-query`; native form commands use `cms-mutation`.
The removed `cms-source` transport grammar is not accepted.

## Official Products

Official schemas, capabilities, mocks, types and Markdown live in feature packages.
The Provider surface selects complete feature implementations; the SDK emits
contracts and exact manifest claims through the [SDK release workflow](../development/sdk-releases.md).
The build bundles system API artifacts only. Collections are authored, built and
published explicitly through the generic Repository APIs and CLI.
The official Provider implements Registry operations for explicitly enabled CMS
instances, exposed through the shared Edge pool.

## Surfaces And Runtimes

| Package | Responsibility |
| --- | --- |
| `@bernouy/ulvia-provider` | Authenticated provider report, binding-derived HTTP transport, cross-domain official capability adapters and durable asynchronous operation execution for admitted `ulvia/cms.*` contracts. |
| `@bernouy/cms-edge` | Stateless HTTP protocols, request-actor resolution, public resource streaming and final security/cache policy. |
| `@bernouy/cms-edge-server` | Shared stateless Edge listener, hostname routing, bounded tenant contexts, scoped control leases and coherent public resource caches. |
| `@bernouy/ulvia-provider-server` | Durable instance registry and credentials, instance-scoped persistence/auth/gateway/files, exact system installation transitions and recovery, operator API and Ulvia Provider listener. |
| `@bernouy/ulvia-cli` | Installation CLI, local release cache, publisher PAT connection and shared Compose lifecycle; sites are created through Control Hosting APIs. |
| `@bernouy/ulvia-client-cli` | Private client CLI and Node composition root: private PAT profiles and local browser onboarding, bundled into `@cyaxis/ulvia-sdk`. |

See [workspace architecture](README.md) for dependency direction and
[repository and gateway flows](../providers/README.md) for runtime wiring.
