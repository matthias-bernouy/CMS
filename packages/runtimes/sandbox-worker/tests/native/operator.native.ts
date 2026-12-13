import { expect } from "bun:test";
import { resolve, join } from "node:path";
import { nativeWorkerFixture } from "./fixture.native";
const f = await nativeWorkerFixture(),
    identity = { owner: "instance-export/provider-a", id: crypto.randomUUID() },
    signal = () => AbortSignal.timeout(60000);
async function operator(args: string[]) {
    const child = Bun.spawn(
        [process.execPath, "--no-macros", "run", resolve(import.meta.dir, "../../src/index.ts"), ...args],
        { stdout: "pipe", stderr: "pipe" },
    );
    const [stdout, stderr, status] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
    ]);
    if (stdout.length > 65536 || stderr.length > 65536) {
        throw new Error("Operator result exceeded fixture bound");
    }
    return { status, value: status ? null : JSON.parse(stdout) };
}
try {
    await f.start();
    await f.client.create(identity, signal());
    await f.client.execute(
        identity,
        1,
        crypto.randomUUID(),
        "await Bun.write('/workspace/export.txt','latest-private-disk');globalThis.onlyMemory=42;",
        async () => null,
        signal(),
    );
    const inventory = await operator(["--inspect", f.file]);
    expect(inventory.status).toBe(0);
    expect(inventory.value.items).toHaveLength(1);
    const inputFile = join(f.directory, "export-request.json"),
        destination = join(f.directory, "export");
    const request = {
        format: "workspace-disk-export-request/v1",
        configurationFile: f.file,
        workspaceKey: inventory.value.items[0].key,
        expectedRevision: inventory.value.items[0].revision,
        outputDirectory: destination,
        acknowledgeCrashConsistent: true,
    };
    await Bun.write(inputFile, JSON.stringify(request));
    expect((await operator(["--export-disk", inputFile])).status).not.toBe(0);
    expect(await Bun.file(join(destination, "receipt.json")).exists()).toBe(false);
    expect((await f.client.get(identity, signal())).state).toBe("active");
    await f.stop();
    const saved = await operator(["--inspect", f.file]);
    expect(saved.value.items[0].state).toBe("suspended");
    const incompatible = join(f.directory, "incompatible-image.json");
    await Bun.write(
        incompatible,
        JSON.stringify({
            ...f.config,
            machine: {
                ...f.config.machine,
                cpuFingerprint: `sha256:${"0".repeat(64)}`,
                rootfs: "/missing/retired-image.ext4",
            },
        }),
    );
    await Bun.write(
        inputFile,
        JSON.stringify({
            ...request,
            configurationFile: incompatible,
            expectedRevision: saved.value.items[0].revision,
        }),
    );
    const exported = await operator(["--export-disk", inputFile]);
    expect(exported.status).toBe(0);
    expect(exported.value.source).toBe("authenticated-saved-generation");
    expect(exported.value.memoryExported).toBe(false);
    const inspect = Bun.spawn(["debugfs", "-R", "cat export.txt", join(destination, "workspace.ext4")], {
        stdout: "pipe",
        stderr: "pipe",
    });
    expect(await new Response(inspect.stdout).text()).toBe("latest-private-disk");
    expect(await inspect.exited).toBe(0);
    await f.start();
    const current = await f.client.get(identity, signal());
    expect(current.revision).toBe(saved.value.items[0].revision);
    await f.client.remove(identity, current.incarnation, current.revision, signal());
    process.stdout.write(
        JSON.stringify({
            passed: true,
            directory: f.directory,
            liveWorkerExportRefused: true,
            missingImageAndCpuMismatchDoNotPreventDiskRecovery: true,
            originalWorkspaceUnchanged: true,
            diskDigest: exported.value.digest,
        }) + "\n",
    );
} finally {
    await f.cleanup();
}
