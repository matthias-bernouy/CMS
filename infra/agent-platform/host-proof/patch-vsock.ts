import { resolve, join } from "node:path";
import { command, hash } from "./assets";
process.umask(0o077);
const root = resolve(import.meta.dir, "../../../artifacts/agent-platform/host-proof");
const prepared = await Bun.file(join(root, "prepared.json")).json();
const directory = String(prepared.directory);
if (!directory.startsWith(root + "/guest-") || !/^[a-f0-9]{16}$/u.test(directory.slice((root + "/guest-").length))) {
    throw new Error("Unexpected proof guest directory");
}
const receiptPath = join(directory, "receipt.json");
const receipt = await Bun.file(receiptPath).json();
if (!String(receipt.purpose).startsWith("Trusted-code feasibility proof only")) {
    throw new Error("Only disposable proof images may be patched");
}
if (receipt.patch) {
    throw new Error("This proof image was already patched; use the reproducible builder for another generation");
}
const image = join(directory, "rootfs.ext4");
if ((await hash(image)) !== receipt.rootfsHash) {
    throw new Error("Proof image hash differs from its receipt");
}
const probe = Bun.spawn(["fuser", image], { stdout: "ignore", stderr: "ignore" });
if ((await probe.exited) !== 1) {
    throw new Error("Proof image may still be open by a process");
}
await command([
    "cc",
    "-O2",
    "-Wall",
    "-Wextra",
    "-Werror",
    "-static",
    join(import.meta.dir, "relay.c"),
    "-o",
    join(root, "vsock-relay"),
]);
const init = join(directory, "vsock-init.sh");
await Bun.write(init, await Bun.file(join(import.meta.dir, "init.sh")).arrayBuffer());
const script = join(directory, "vsock-patch.debugfs");
const lines = [
    "rm /init",
    `write ${init} /init`,
    "set_inode_field /init mode 0100755",
    "set_inode_field /init uid 0",
    "set_inode_field /init gid 0",
    `write ${join(root, "vsock-relay")} /runtime/vsock-relay`,
    "set_inode_field /runtime/vsock-relay mode 0100755",
    "set_inode_field /runtime/vsock-relay uid 0",
    "set_inode_field /runtime/vsock-relay gid 0",
];
await Bun.write(script, lines.join("\n") + "\n");
await command(["debugfs", "-w", "-f", script, image]);
await Bun.write(
    receiptPath,
    JSON.stringify(
        {
            ...receipt,
            rootfsHash: await hash(image),
            patch: { relayHash: await hash(join(root, "vsock-relay")), initHash: await hash(init) },
        },
        null,
        2,
    ),
);
console.log("Patched only the verified disposable guest image with the vsock relay");
