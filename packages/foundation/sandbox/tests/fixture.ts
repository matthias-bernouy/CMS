import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { LocalKekRingProvider } from "@bernouy/envelope-crypto";
import type { SnapshotBinding } from "../src/exports/snapshots";
export const binding: SnapshotBinding = {
    scopeId: "owner-a",
    environmentId: "environment",
    snapshotId: "snapshot",
    generation: 1,
    imageDigest: `sha256:${"a".repeat(64)}`,
    kind: "memory",
};
export async function fixture() {
    const root = await mkdtemp(join(tmpdir(), "sandbox-sealed-test-"));
    const source = join(root, "source"),
        sealed = join(root, "sealed"),
        restored = join(root, "restored");
    const bytes = randomBytes(256 * 1024 + 31);
    await Bun.write(source, bytes);
    const keys = new LocalKekRingProvider("test", { test: randomBytes(32) });
    return {
        root,
        source,
        sealed,
        restored,
        bytes,
        keys,
        options: { source, destination: sealed, binding, maxBytes: 1024 * 1024, keys },
        cleanup: () => rm(root, { recursive: true, force: true }),
    };
}
