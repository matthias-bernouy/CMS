# @bernouy/cms-edge-server

Private production composition root for a shared stateless CMS Edge listener.
One process serves multiple logical instances; creating a site starts no process.

## Configuration and routing

The runtime reads `CMS_HOSTING_PROVIDER_URL` and `CMS_HOSTING_EDGE_SECRET`.
Every ingress resolves its hostname through the admitted `ulvia/provider.routing`
contract. The result binds the instance, domain revision, canonical origin and
short-lived control lease. Unknown/inactive domains never select a default site.
The former single-instance endpoint/token configuration is rejected.

Each bounded tenant context composes its own Gateway, actor resolution, route
metadata, diagnostics and resource cache. Installations control calls supply
exact selected routes and invocation tokens. Content renders Pages, collection
assets, sitemap and robots behind `delivery.resolve-resource`; no Content
repository or renderer is injected into Edge. Shared resource revisions invalidate
warmed caches after acknowledged Content, collection, selection and Files writes.

The Edge owns no database, persistent files, account sessions, migration state or
Provider operator credential. Response bodies retain their context lease until
completion, cancellation or abort. Runtimes enforce context/load/concurrency bounds.

## Run

Prepare bootstrap/browser outputs and configure the required environment, then:

```sh
bun run packages/runtimes/cms-edge-server/src/index.ts
```

Ordinary installations use the CLI's shared Compose definition. See
[installation](../../../docs/installation/README.md),
[shared hosting](../../../docs/architecture/shared-hosting.md) and
[Content delivery](../../../docs/architecture/content-delivery.md).
This package is a private deployment unit, licensed under [MIT](../../../LICENSE).
