import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const workspace = resolve(import.meta.dir, "../../..");
const sdk = join(workspace, "artifacts/client-sdk/package");
const metadata = JSON.parse(await readFile(join(import.meta.dir, "plugin.json"), "utf8"));
const sdkMetadata = JSON.parse(await readFile(join(sdk, "package.json"), "utf8"));
if (sdkMetadata.name !== "@cyaxis/ulvia-sdk") {
    throw new Error("Build the Ulvia SDK before packaging the plugin");
}
const output = join(workspace, "artifacts/client-sdk/plugin");
const plugin = join(output, metadata.name);
await rm(plugin, { recursive: true, force: true });
await mkdir(join(plugin, ".codex-plugin"), { recursive: true });
await mkdir(join(plugin, "skills/ulvia"), { recursive: true });
for (const name of ["package.json", "LICENSE", "README.md", "SKILL.md", "dist", "types"]) {
    await cp(join(sdk, name), join(plugin, "skills/ulvia", name), { recursive: true });
}
for (const name of ["plugin.json", "README.md", "assets"]) {
    await cp(join(import.meta.dir, name), join(plugin, name), { recursive: true });
}
const { $schema: _schema, extensions, ...portable } = metadata;
const openai = extensions["com.openai"];
await writeFile(
    join(plugin, ".codex-plugin/plugin.json"),
    JSON.stringify(
        {
            ...portable,
            interface: openai.interface,
            requires_local_executor: openai.requires_local_executor,
            extensions: { "com.openai": { onboardingSkill: openai.onboardingSkill } },
            skills: "./skills",
        },
        null,
        2,
    ) + "\n",
);
const archive = join(output, `${metadata.name}-${metadata.version}.tar.gz`);
const child = Bun.spawn(["tar", "-czf", archive, "-C", output, metadata.name], {
    stdout: "inherit",
    stderr: "inherit",
});
if ((await child.exited) !== 0) {
    throw new Error("Plugin archive creation failed");
}
console.log(JSON.stringify({ archive, pluginVersion: metadata.version, sdkVersion: sdkMetadata.version }));
