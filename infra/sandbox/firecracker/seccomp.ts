import { join } from "node:path";
import { createHash } from "node:crypto";
import { rename, rm } from "node:fs/promises";
const commit = "a0fa70805f742f7da15b367770d802ea2a86c68b";
const digest = "3320527d4568265ac97a077609b1bfd4cfd0d789eeb9239b7e094b1526675406";
const upstream = `https://raw.githubusercontent.com/moby/profiles/${commit}/seccomp/default.json`;
/** Proof-only startup policy. Firecracker's own VMM seccomp remains enabled. */
export async function prepareSeccomp(root: string) {
    const path = join(root, "moby-seccomp.json");
    if (!(await Bun.file(path).exists())) {
        const temporary = `${path}.partial-${crypto.randomUUID()}`;
        try {
            const child = Bun.spawn(
                [
                    "curl",
                    "--fail",
                    "--silent",
                    "--show-error",
                    "--proto",
                    "=https",
                    "--max-time",
                    "30",
                    "--max-filesize",
                    "131072",
                    upstream,
                    "--output",
                    temporary,
                ],
                { stdout: "ignore", stderr: "inherit" },
            );
            if (await child.exited) {
                throw new Error("Pinned jailer startup profile download failed");
            }
            const bytes = await Bun.file(temporary).arrayBuffer();
            if (createHash("sha256").update(new Uint8Array(bytes)).digest("hex") !== digest) {
                throw new Error("Pinned jailer startup profile hash mismatch");
            }
            await rename(temporary, path);
        } finally {
            await rm(temporary, { force: true });
        }
    }
    const bytes = await Bun.file(path).arrayBuffer();
    if (createHash("sha256").update(new Uint8Array(bytes)).digest("hex") !== digest) {
        throw new Error("Cached jailer startup profile hash mismatch");
    }
    const profile = JSON.parse(new TextDecoder().decode(bytes));
    profile.syscalls.push({ names: ["pivot_root"], action: "SCMP_ACT_ALLOW", includes: { caps: ["CAP_SYS_ADMIN"] } });
    await Bun.write(join(root, "jailer-seccomp.json"), JSON.stringify(profile, null, 2));
    await Bun.write(
        join(root, "seccomp-provenance.json"),
        JSON.stringify(
            {
                upstream,
                commit,
                sha256: digest,
                change: "Allow pivot_root only with CAP_SYS_ADMIN for trusted jailer startup; VMM retains its own seccomp filter.",
            },
            null,
            2,
        ),
    );
}
