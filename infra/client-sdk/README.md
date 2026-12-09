# SDK and plugin distributions

The SDK/CLI and the current OpenAI/Codex plugin share the Ulvia distribution
version. The root release workflow builds and seals their archives alongside
the server CLI, images and catalogue:

```sh
bun run verify
# Commit reviewed executable sources before this build.
bun run build --version VERSION
bun run validate-upgrade --version VERSION
bun run publish --version VERSION
```

Choose an exact target with a reviewed predecessor/native journey; see
[publication](../../docs/development/publication.md).

The release produces `artifacts/distributions/VERSION/sdk/cyaxis-ulvia-sdk-VERSION.tgz`
and `artifacts/distributions/VERSION/plugins/ulvia-sdk-VERSION.tar.gz`. The existing
CLI receipt records their version and hashes. Publication reads only these
sealed files, publishes both npm packages and promotes their release channels
only after the catalogue succeeds. It never regenerates the plugin at publish time.

The SDK npm package also contains the exact plugin archive under `plugins/`.
The plugin includes only the SDK runtime, types and guides, so there is no
recursive archive. No credentials or saved connection are packaged. Plugin
catalogue submission and updates to installed plugins remain separate operations.
No dedicated Claude package is currently generated.

For setup without a plugin, use the [copy-and-paste installation text](../../docs/agents/README.md).

## Build and test only the clients

This command avoids building Docker images and does not create a complete
publishable distribution receipt:

```sh
bun run infra/distribution/clients/build.ts --version VERSION
npm install ./artifacts/distributions/VERSION/sdk/cyaxis-ulvia-sdk-VERSION.tgz --prefix ./artifacts/client-sdk/consumer --ignore-scripts --offline
node infra/client-sdk/consumer.mjs
bun run infra/client-sdk/native.ts
```

The consumer verifies the installed Node adapter, private profile replacement
and logout against a local refusal server. The native journey verifies actual
HTTP operations with a PAT on disposable Edge/Provider/Mongo processes. These
checks do not publish or change live instances.

For standalone development, run `infra/client-sdk/build.ts --version VERSION`,
then `infra/client-sdk/plugin/build.ts --version VERSION`. Both require an
explicit valid release version; the plugin refuses a mismatched SDK version.
The versionless plugin template, README and icon are in `infra/client-sdk/plugin`.
The skill and runtime are copied from the freshly built SDK. Node.js 22 or later
and a local executor are required at use.

For real model-token, task-quality and latency evidence, use
[the agent runner](../client-agent/README.md). Package bytes alone cannot
establish end-to-end token or billing savings.
