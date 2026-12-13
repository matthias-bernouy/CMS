import { createHash } from "node:crypto";
import { mkdir, chmod } from "node:fs/promises";
import { join, resolve } from "node:path";
const repository = resolve(import.meta.dir, "../../.."),
    directory = join(repository, "artifacts/agent-platform/worker-runtime");
process.umask(0o077);
await mkdir(directory, { recursive: true, mode: 0o700 });
const result = await Bun.build({
    entrypoints: [join(repository, "packages/runtimes/sandbox-worker/src/index.ts")],
    target: "bun",
    format: "esm",
    minify: true,
});
if (!result.success || result.outputs.length !== 1) {
    throw new AggregateError(result.logs, "Worker runtime bundle failed");
}
const bytes = new Uint8Array(await result.outputs[0]!.arrayBuffer()),
    digest = createHash("sha256").update(bytes).digest("hex"),
    file = join(directory, `worker-${digest}.mjs`);
if (await Bun.file(file).exists()) {
    if (
        createHash("sha256")
            .update(new Uint8Array(await Bun.file(file).arrayBuffer()))
            .digest("hex") !== digest
    ) {
        throw new Error("Existing immutable worker bundle differs");
    }
} else {
    await Bun.write(file, bytes);
    await chmod(file, 0o600);
}
const receipt = {
    format: "sandbox-worker-bundle/v1",
    file,
    digest: `sha256:${digest}`,
    bytes: bytes.byteLength,
    bunVersion: Bun.version,
    platform: "linux-x64",
    prerequisites: [
        "Docker CLI and daemon",
        "flock",
        "KVM",
        "private local filesystem",
        "operator-admitted guest/VMM/kernel assets",
    ],
    protocol: "ulvia-workspace/1",
};
await Bun.write(join(directory, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n");
process.stdout.write(JSON.stringify(receipt) + "\n");
