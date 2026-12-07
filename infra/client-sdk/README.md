# Experimental SDK distribution

The package is not published to a registry. Build and install its tarball locally:

```sh
bun run infra/client-sdk/build.ts --version=1.0.0-experiment.8
npm pack ./artifacts/client-sdk/package --pack-destination ./artifacts/client-sdk --ignore-scripts --offline
npm install ./artifacts/client-sdk/cyaxis-ulvia-sdk-1.0.0-experiment.8.tgz --prefix ./artifacts/client-sdk/consumer --ignore-scripts --offline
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
