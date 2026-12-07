import { cp, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { command } from "../../process";
import { distributionRoot, versionArgument } from "../options";
import { readClientArtifacts } from "./artifacts";

const version = versionArgument(
    Bun.argv.slice(2),
    "Usage: bun run infra/distribution/clients/build.ts --version <version>",
);
const root = resolve(import.meta.dir, "../../..");
const destination = distributionRoot(root, version);
const sdk = join(root, "artifacts/client-sdk/package");
const pluginArchive = `ulvia-sdk-${version}.tar.gz`;
const sdkArchive = `cyaxis-ulvia-sdk-${version}.tgz`;
await command(["bun", "run", "infra/client-sdk/build.ts", "--version", version], { cwd: root });
await command(["bun", "run", "infra/client-sdk/plugin/build.ts", "--version", version], { cwd: root });
await mkdir(join(destination, "plugins"), { recursive: true });
await mkdir(join(destination, "sdk"), { recursive: true });
await mkdir(join(sdk, "plugins"), { recursive: true });
const plugin = join(root, "artifacts/client-sdk/plugin", pluginArchive);
await cp(plugin, join(destination, "plugins", pluginArchive));
// One copy in npm makes the generated plugin downloadable without a separate hosting service.
// The plugin embeds only SDK runtime files; it never includes this enclosing archive.
await cp(plugin, join(sdk, "plugins", pluginArchive));
await command(["bun", "pm", "pack", "--filename", sdkArchive], { cwd: sdk });
await cp(join(sdk, sdkArchive), join(destination, "sdk", sdkArchive));
console.log(JSON.stringify(await readClientArtifacts(destination, version)));
