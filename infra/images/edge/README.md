# Ulvia Edge image

This image contains only the stateless CMS Edge runtime and the browser
assets it serves. Build and publish the complete official distribution from the workspace root:

```bash
bun run verify
# Commit reviewed executable sources before this build.
bun run build --version VERSION
bun run validate-upgrade --version VERSION
bun run publish --version VERSION
```

The image hosts a shared Edge listener. Configure `CMS_HOSTING_PROVIDER_URL`
and `CMS_HOSTING_EDGE_SECRET`; hostname routing selects each logical instance
through the admitted Routing contract. It owns no database, persistent file store
or Provider listener. See [shared hosting](../../../docs/architecture/shared-hosting.md).

Image tests live in [`tests/images/edge`](../../../tests/images/edge).
Run them from the workspace root with `bun test ./tests/images/edge`.
