import { mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { LocalKekRingProvider } from "@bernouy/envelope-crypto";
import { sealSnapshotFile, openSnapshotFile } from "@bernouy/sandbox/snapshots";
import type { SnapshotBinding, SealedSnapshotFile } from "@bernouy/sandbox/snapshots";
const files = [
    ["memory", "memory.snapshot", 256 * 1024 ** 2],
    ["state", "state.snapshot", 16 * 1024 ** 2],
    ["disk", "disk.snapshot.ext4", 64 * 1024 ** 2],
] as const;
/** Test-only in-memory KEK; production key persistence and quotas are separate. */
export function sealedProof(directory: string, imageDigest: string) {
    const keys = new LocalKekRingProvider("proof", { proof: randomBytes(32) });
    const binding = {
        scopeId: "proof-instance:proof-provider",
        environmentId: "proof-environment",
        snapshotId: crypto.randomUUID(),
        generation: 1,
        imageDigest,
    };
    const plaintext = join(directory, "snapshots");
    const destination = join(directory, "sealed");
    let manifestDigest: string | undefined;
    const checksum = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
    const clearPlaintext = async () => {
        for (const [, name] of files) {
            await rm(join(plaintext, name), { force: true });
        }
    };
    return {
        clearPlaintext,
        async seal() {
            const temporary = join(directory, `sealing-${crypto.randomUUID()}`);
            await mkdir(temporary, { mode: 0o700 });
            let committed = false;
            try {
                const manifests: SealedSnapshotFile[] = [];
                for (const [kind, name, maximum] of files) {
                    manifests.push(
                        await sealSnapshotFile({
                            source: join(plaintext, name),
                            destination: join(temporary, `${kind}.sealed`),
                            binding: { ...binding, kind },
                            maxBytes: maximum,
                            keys,
                        }),
                    );
                }
                const body = JSON.stringify({ format: "sealed-proof/v1", files: manifests });
                const descriptor = await open(join(temporary, "manifest.json"), "wx", 0o600);
                try {
                    await descriptor.writeFile(body);
                    await descriptor.sync();
                } finally {
                    await descriptor.close();
                }
                await rename(temporary, destination);
                const parent = await open(directory, "r");
                try {
                    await parent.sync();
                } finally {
                    await parent.close();
                }
                manifestDigest = checksum(body);
                committed = true;
            } finally {
                if (!committed) {
                    await rm(temporary, { recursive: true, force: true });
                }
            }
        },
        async restore(scopeId = binding.scopeId) {
            const body = await Bun.file(join(destination, "manifest.json")).text();
            if (body.length > 65536 || !manifestDigest || checksum(body) !== manifestDigest) {
                throw new Error("Sealed snapshot set manifest changed");
            }
            const metadata = JSON.parse(body);
            if (
                metadata.format !== "sealed-proof/v1" ||
                !Array.isArray(metadata.files) ||
                metadata.files.length !== 3
            ) {
                throw new Error("Invalid snapshot set");
            }
            try {
                for (let index = 0; index < files.length; index++) {
                    const [kind, name, maximum] = files[index]!;
                    const expected: SnapshotBinding = { ...binding, scopeId, kind };
                    await openSnapshotFile(
                        {
                            source: join(destination, `${kind}.sealed`),
                            destination: join(plaintext, name),
                            binding: expected,
                            maxBytes: maximum,
                            keys,
                        },
                        metadata.files[index],
                    );
                }
            } catch (error) {
                await clearPlaintext();
                throw error;
            }
        },
    };
}
