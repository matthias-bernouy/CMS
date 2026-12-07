# Experimental SDK distribution

The package is not published to a registry. Build and install its tarball locally:

```sh
bun run infra/client-sdk/build.ts --version=1.0.0-experiment.13
npm pack ./artifacts/client-sdk/package --pack-destination ./artifacts/client-sdk --ignore-scripts --offline
npm install ./artifacts/client-sdk/cyaxis-ulvia-sdk-1.0.0-experiment.13.tgz --prefix ./artifacts/client-sdk/consumer --ignore-scripts --offline
node infra/client-sdk/consumer.mjs
bun run infra/client-sdk/native.ts
```

`consumer.mjs` verifies the installed Node adapter's public client/error identity,
private connection replacement and logout. It uses a fake PAT and local refusal
server. The native journey separately verifies actual admitted HTTP operations,
PAT handling and Edge behavior on a disposable Mongo/Repository/Provider/Edge stack.

`benchmark.ts` measures serialized metadata and local adapter work, without a model.
For actual model-token, task-quality and latency evidence, use
[the agent runner](../client-agent/README.md). Never interpret catalogue bytes as
end-to-end token or billing savings.

## Plugin distribution

After building the SDK, package the single-skill Ulvia plugin:

```sh
bun run infra/client-sdk/plugin/build.ts
```

The archive is emitted under artifacts/client-sdk/plugin. The versioned plugin
manifest, README and icon are in infra/client-sdk/plugin; the skill and runtime
are copied only from the freshly built SDK. The archive has no saved connection,
MCP server or OAuth configuration. Uploading or publishing remains a separate
explicit operation. Node.js 22 or later and a local executor are required at use.
