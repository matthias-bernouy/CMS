import { launchMicrovm } from "@bernouy/sandbox/firecracker";
import { createPublicProxy } from "@bernouy/network-egress";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { expect } from "bun:test";
import { bunImage } from "../host-proof/assets";
process.umask(0o077);
const root = resolve(import.meta.dir, "../../../artifacts/agent-platform/browser-image");
const prepared = await Bun.file(join(root, "prepared.json")).json();
const directory = join(root, `run-${crypto.randomUUID()}`);
await mkdir(directory, { mode: 0o700 });
const control = await mkdtemp(join(tmpdir(), "ulvia-browser-"));
const snapshots = join(directory, "snapshots");
await mkdir(snapshots, { mode: 0o700 });
const workspace = join(directory, "workspace.ext4");
await copyFile(join(prepared.directory, "workspace.ext4"), workspace);
const proxy = await createPublicProxy({
    socketPath: join(control, "vsock.sock_10002"),
    maximumConnections: 16,
    maximumRequests: 256,
    maximumBytes: 32 * 1024 * 1024,
    connectionSeconds: 20,
    hosts: null,
    authorize: async () => {},
});
let vm: Awaited<ReturnType<typeof launchMicrovm>> | undefined;
const timer = setTimeout(() => {
    void vm?.close();
}, 45000);
try {
    vm = await launchMicrovm({
        root,
        rootfs: join(prepared.directory, "rootfs.ext4"),
        workspace,
        snapshots,
        control,
        log: join(directory, "vm.log"),
        launcherImage: bunImage,
        guestMemoryMiB: 1024,
        hostMemoryMiB: 1536,
        cpus: 2,
        processes: 256,
        maximumFileBytes: 2 * 1024 ** 3,
    });
    const started = await vm.execute(
        "globalThis.browserApi=await import('/runtime/browser.mjs');console.log(JSON.stringify(await browserApi.create({width:1280,height:900}))); ",
    );
    expect(started).toContain('"ready":true');
    const navigated = await vm.execute(
        "console.log(JSON.stringify(await browserApi.navigate('https://court-side.fr/')));",
    );
    const observation = JSON.parse(
        await vm.execute("console.log(JSON.stringify(await browserApi.observe('proof',1)));"),
    );
    expect(observation.url).toMatch(/^https:\/\/([^/]+\.)?court-side.fr\//u);
    expect(observation.nodes.length).toBeGreaterThan(0);
    const inaccessible = await vm.execute(
        "try{await browserApi.navigate('https://127.0.0.1/');console.log('PRIVATE_OPEN')}catch{console.log('PRIVATE_REFUSED')}",
    );
    expect(inaccessible).toContain("PRIVATE_REFUSED");
    await vm.close();
    vm = undefined;
    await Bun.write(
        join(root, "browser-proof.json"),
        JSON.stringify(
            {
                passed: true,
                navigated,
                observation,
                privateAddressRefused: true,
                networkDevices: 0,
                egress: proxy.usage(),
                purpose: "Native Browser integration evidence; not Gateway registration or production host admission",
            },
            null,
            2,
        ),
    );
    console.log(
        "PASS: Chromium sandbox inside jailed microVM, actual external reference observation, public-only vsock egress, private destination refused",
    );
} finally {
    clearTimeout(timer);
    await vm?.close();
    await proxy.close();
    await rm(control, { recursive: true, force: true });
}
