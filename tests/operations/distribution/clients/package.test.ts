import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { command } from "../../../../infra/process";
import { readClientArtifacts } from "../../../../infra/distribution/clients/artifacts";

const root = resolve(import.meta.dir, "../../../..");
const version = "1.2.3-package-test";
const destination = join(root, "artifacts/distributions", version);
async function archiveFile(archive: string, path: string): Promise<Uint8Array> {
    const process = Bun.spawn(["tar", "-xOf", archive, path], { stdout: "pipe", stderr: "pipe" });
    const [exit, bytes, stderr] = await Promise.all([
        process.exited,
        new Response(process.stdout).bytes(),
        new Response(process.stderr).text(),
    ]);
    expect({ exit, stderr }).toEqual({ exit: 0, stderr: "" });
    return bytes;
}
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));

test("real release archives share one version, bundle the same plugin bytes and contain no recursive archives", async () => {
    await command([process.execPath, "run", "infra/distribution/clients/build.ts", "--version", version], {
        cwd: root,
        capture: true,
    });
    const receipt = await readClientArtifacts(destination, version);
    const sdk = join(destination, "sdk", receipt.sdk.archive);
    const plugin = join(destination, "plugins", receipt.plugins[0]!.archive);
    const portable = json(await archiveFile(plugin, "ulvia-sdk/plugin.json"));
    const codex = json(await archiveFile(plugin, "ulvia-sdk/.codex-plugin/plugin.json"));
    const embedded = json(await archiveFile(plugin, "ulvia-sdk/skills/ulvia/package.json"));
    const npm = json(await archiveFile(sdk, "package/package.json"));
    expect([portable.version, codex.version, embedded.version, npm.version]).toEqual(Array(4).fill(version));
    expect(portable.name).toBe(codex.name);
    expect(portable.extensions["com.openai"].interface.displayName).toBe("Ulvia");
    expect(portable.extensions["com.openai"].interface.shortDescription.length).toBeLessThanOrEqual(30);
    expect(embedded.name).toBe("@cyaxis/ulvia-sdk");
    expect(npm.name).toBe(embedded.name);
    expect(await archiveFile(sdk, `package/plugins/${receipt.plugins[0]!.archive}`)).toEqual(
        new Uint8Array(await readFile(plugin)),
    );
    const paths = (await command(["tar", "-tzf", plugin], { capture: true })).split("\n").filter(Boolean);
    expect(paths.some((path) => path.endsWith("skills/ulvia/SKILL.md"))).toBe(true);
    expect(paths.some((path) => /(?:^|\/)(?:node_modules|\.config|\.env)(?:\/|$)/u.test(path))).toBe(false);
    expect(paths.some((path) => /\.(?:tgz|tar\.gz)$/u.test(path))).toBe(false);
    const before = await readFile(plugin);
    const mismatch = Bun.spawn([process.execPath, "run", "infra/client-sdk/plugin/build.ts", "--version", "9.0.0"], {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe",
    });
    const [exit, error] = await Promise.all([mismatch.exited, new Response(mismatch.stderr).text()]);
    expect(exit).not.toBe(0);
    expect(error).toContain("same release version");
    await new Response(mismatch.stdout).arrayBuffer();
    expect(await readFile(plugin)).toEqual(before);
}, 60_000);
