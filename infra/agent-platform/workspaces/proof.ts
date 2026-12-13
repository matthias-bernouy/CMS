import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, open } from "node:fs/promises";
import { join, resolve } from "node:path";
import { FieldCrypto, LocalKekRingProvider, encryptAesGcm, decryptAesGcm } from "@bernouy/envelope-crypto";
import { FileWorkspaceStore, MicrovmWorkspaceDriver, WorkspaceController } from "@bernouy/sandbox/workspaces";
import type { WorkspaceMachineProfile, WorkspaceOptions } from "@bernouy/sandbox/workspaces";
import { hash, kernelHash } from "../host-proof/assets";
process.umask(0o077);
const root = resolve(import.meta.dir, "../../../artifacts/agent-platform/host-proof");
const prepared = await Bun.file(join(root, "prepared.json")).json();
const receipt = await Bun.file(join(prepared.directory, "receipt.json")).json();
if (
    (await hash(join(root, "vmlinux-6.1.188"))) !== kernelHash ||
    (await hash(join(prepared.directory, "rootfs.ext4"))) !== receipt.rootfsHash
) {
    throw new Error("Proof assets differ from their exact receipts");
}
const output = resolve(import.meta.dir, "../../../artifacts/agent-platform/workspaces");
await mkdir(output, { recursive: true, mode: 0o700 });
const directory = await mkdtemp(join(output, "proof-"));
const key = randomBytes(32);
const keyFile = await open(join(directory, "key.json"), "wx", 0o600);
try {
    await keyFile.writeFile(JSON.stringify({ active: "proof", keys: { proof: key.toString("base64") } }));
    await keyFile.sync();
} finally {
    await keyFile.close();
}
const field = new FieldCrypto(
    "worker-proof",
    {
        encrypt: async (_scope, plaintext) => encryptAesGcm(plaintext, key),
        decrypt: async (_scope, blob) => decryptAesGcm(blob, key).toString("utf8"),
    },
    randomBytes(32),
);
const store = new FileWorkspaceStore(join(directory, "records"), field, 4096);
const application = await Bun.file(
    resolve(import.meta.dir, "../../../artifacts/agent-system/execution-profile.json"),
).json();
const profile: WorkspaceMachineProfile = {
    root,
    rootfs: join(prepared.directory, "rootfs.ext4"),
    workspaceTemplate: join(prepared.directory, "workspace.ext4"),
    directory: join(directory, "machines"),
    diskBytes: 64 * 1024 ** 2,
    hostId: createHash("sha256").update(directory).digest("hex"),
    imageDigest: `sha256:${createHash("sha256")
        .update(JSON.stringify({ kernelHash, rootfs: receipt.rootfsHash, vmm: "1.18.0" }))
        .digest("hex")}`,
    keys: new LocalKekRingProvider("proof", { proof: key }),
    launcherImage: application.javascript.launcherImage,
    guestMemoryMiB: 256,
    hostMemoryMiB: 768,
    cpus: 1,
    processes: 128,
    maximumFileBytes: 2 * 1024 ** 3,
};
let driver = new MicrovmWorkspaceDriver(profile);
let clock = Date.now();
const options: WorkspaceOptions = {
    store,
    driver,
    now: () => clock,
    assertHeld() {},
    limits: {
        maximumWorkspaces: 2,
        maximumActive: 1,
        maximumPerOwner: 2,
        maximumActivePerOwner: 1,
        maximumExecutions: 128,
        maximumOutputBytes: 65536,
        idleMilliseconds: 900000,
        retentionMilliseconds: 30 * 86400000,
    },
};
const identity = { owner: "native-proof/installation-a", id: crypto.randomUUID() };
let controller = await WorkspaceController.open(options);
const signal = () => AbortSignal.timeout(60000);
const bridge = async () => ({ value: "authorized-current-task" });
try {
    const started = performance.now();
    await controller.create(identity, signal());
    const first = await controller.execute(
        identity,
        1,
        crypto.randomUUID(),
        "globalThis.persisted=42;const fs=await import('node:fs/promises');await fs.writeFile('retained.txt','durable');console.log(await ulvia.call('proof'));",
        bridge,
        signal(),
    );
    if (!first.output.includes("authorized-current-task")) {
        throw new Error("Controlled SDK bridge failed");
    }
    clock += 900001;
    await controller.tick(signal());
    if (controller.get(identity).state !== "suspended") {
        throw new Error("Idle suspension failed");
    }
    await controller.close(signal());
    driver = new MicrovmWorkspaceDriver(profile);
    controller = await WorkspaceController.open({ ...options, driver });
    await controller.resume(identity, 1, signal());
    const restored = await controller.execute(
        identity,
        2,
        crypto.randomUUID(),
        "console.log({variable:globalThis.persisted,file:await(await import('node:fs/promises')).readFile('retained.txt','utf8')});",
        bridge,
        signal(),
    );
    if (!restored.output.includes("42") || !restored.output.includes("durable")) {
        throw new Error("Memory/disk restoration failed");
    }
    let foreignRefused = false;
    try {
        controller.get({ ...identity, owner: "native-proof/installation-b" });
    } catch {
        foreignRefused = true;
    }
    if (!foreignRefused) {
        throw new Error("Foreign installation acquired the workspace");
    }
    await controller.suspend(identity, 2, signal());
    await controller.remove(identity, 2, controller.get(identity).revision);
    await Bun.write(
        join(output, "result.json"),
        JSON.stringify(
            {
                passed: true,
                directory,
                retainedVariableAndFile: true,
                supervisorReopened: true,
                foreignRefused,
                deleted: controller.get(identity).state,
                elapsedMs: performance.now() - started,
                first,
                restored,
            },
            null,
            2,
        ),
    );
    console.log(JSON.stringify({ passed: true, directory, restored, foreignRefused }));
} finally {
    for (const record of await store.load()) {
        await driver.stop(record);
    }
}
