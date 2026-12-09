# Ulvia Provider image

This image contains only the official multi-instance Provider runtime. Build
and publish the complete official distribution from the workspace root:

```bash
bun run verify
# Commit reviewed executable sources before this build.
bun run build --version VERSION
bun run validate-upgrade --version VERSION
bun run publish --version VERSION
```

The Provider owns database access, instance provisioning and file storage. It
does not contain an Edge listener or a separate Repository server.
Explicit Registry instances use the same Provider, shared Edge pool and proxy.
Exact admitted bootstrap resources are bundled with the image, so provisioning
does not depend on an available remote Repository.

The image includes the pinned embedding model in `/opt/ulvia/models` and sets
`ULVIA_EMBEDDING_MODEL_DIR` to require local loading. It needs no Internet access
for model loading or inference. See [model packaging](../../models/README.md)
for build caches, native preparation and the offline image test.

Image tests live in [`tests/images/provider`](../../../tests/images/provider).
Run them from the workspace root with `bun test ./tests/images/provider`.

Set `ULVIA_RETENTION_PROVIDER_IMAGE` to an exact image reference to also verify
the real retention entrypoint and Provider startup against an isolated MongoDB
on an internal network with an unreachable public Repository.
