import { expect, test } from "bun:test";
import { mkdtemp, mkdir, readdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalKekRingProvider } from "@bernouy/envelope-crypto";
import { WorkspaceArchive } from "../../src/workspaces/driver/archive";
test("explicit cold recovery can retire interrupted save staging without deleting the committed generation", async () => {
    const directory = await mkdtemp(join(tmpdir(), "ulvia-generation-recovery-"));
    const archive = new WorkspaceArchive(
        new LocalKekRingProvider("fixture", { fixture: Buffer.alloc(32, 1) }),
        1024,
        1024,
    );
    const kept = crypto.randomUUID(),
        pending = crypto.randomUUID(),
        root = join(directory, "generations");
    try {
        await archive.retire(directory, null);
        await mkdir(join(root, kept), { recursive: true });
        await mkdir(join(root, pending));
        await archive.retire(directory, kept);
        expect(await readdir(root)).toEqual([kept]);
        await mkdir(join(root, pending));
        await expect(archive.retire(directory, crypto.randomUUID())).rejects.toThrow("committed snapshot");
        expect((await readdir(root)).sort()).toEqual([kept, pending].sort());
        await archive.retire(directory, null);
        expect(await readdir(root)).toEqual([]);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
test("generation reconciliation validates the whole bounded inventory before removing anything", async () => {
    const directory = await mkdtemp(join(tmpdir(), "ulvia-generation-inventory-"));
    const archive = new WorkspaceArchive(
        new LocalKekRingProvider("fixture", { fixture: Buffer.alloc(32, 1) }),
        1024,
        1024,
    );
    const root = join(directory, "generations"),
        kept = crypto.randomUUID(),
        pending = crypto.randomUUID();
    try {
        await mkdir(join(root, kept), { recursive: true });
        await mkdir(join(root, pending));
        await symlink(directory, join(root, crypto.randomUUID()));
        const before = (await readdir(root)).sort();
        await expect(archive.retire(directory, kept)).rejects.toThrow("inventory");
        expect((await readdir(root)).sort()).toEqual(before);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
