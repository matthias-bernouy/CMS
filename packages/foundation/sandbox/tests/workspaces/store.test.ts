import { expect, test } from "bun:test";
import { mkdtemp, readdir, rename, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { FieldCrypto, encryptAesGcm, decryptAesGcm } from "@bernouy/envelope-crypto";
import { FileWorkspaceStore, workspaceKey } from "../../src/exports/workspaces";
import { fixture, identity, signal } from "./fixture";
function cipher(key = randomBytes(32)) {
    return new FieldCrypto(
        "test-worker",
        {
            encrypt: async (_scope, plaintext) => encryptAesGcm(plaintext, key),
            decrypt: async (_scope, blob) => decryptAesGcm(blob, key).toString("utf8"),
        },
        randomBytes(32),
    );
}
test("encrypted filesystem records reopen, reject key loss and bind ciphertext to the owner filename", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-workspace-records-"));
    const f = await fixture(),
        id = identity(),
        key = randomBytes(32);
    try {
        await f.controller.create(id, signal());
        const record = f.stored.get(workspaceKey(id))!;
        const store = new FileWorkspaceStore(root, cipher(key), 2);
        await store.save(record);
        const file = join(root, `${workspaceKey(id)}.json`);
        expect(await Bun.file(file).text()).not.toContain(id.owner);
        expect(await new FileWorkspaceStore(root, cipher(key), 2).load()).toEqual([record]);
        await expect(new FileWorkspaceStore(root, cipher(), 2).load()).rejects.toThrow();
        const foreign = { ...id, owner: "other-instance/other-provider" };
        await rename(file, join(root, `${workspaceKey(foreign)}.json`));
        await expect(store.load()).rejects.toThrow("owner binding");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
test("crashed private metadata staging is reconciled but symlinks and corrupted committed records fail closed", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-workspace-records-"));
    const f = await fixture(),
        id = identity();
    try {
        await f.controller.create(id, signal());
        const field = cipher(),
            store = new FileWorkspaceStore(root, field, 2);
        await store.save(f.stored.get(workspaceKey(id))!);
        const pending = `.${workspaceKey(id)}-${crypto.randomUUID()}.pending`;
        await Bun.write(join(root, pending), "interrupted encrypted metadata");
        const inspection = new FileWorkspaceStore(root, field, 2, true);
        expect(await inspection.load()).toHaveLength(1);
        expect(await readdir(root)).toContain(pending);
        await expect(inspection.save(f.stored.get(workspaceKey(id))!)).rejects.toThrow("inspection-only");
        expect(await store.load()).toHaveLength(1);
        expect(await readdir(root)).not.toContain(pending);
        const file = join(root, `${workspaceKey(id)}.json`);
        await Bun.write(file, "corrupted");
        await expect(store.load()).rejects.toThrow();
        expect(await Bun.file(file).text()).toBe("corrupted");
        await rm(file);
        await symlink("/etc/passwd", file);
        await expect(store.load()).rejects.toThrow("invalid");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
test("metadata writes reserve bounded inventory before IO, refuse excess without changing existing records and reclaim replaced bytes", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-workspace-budget-")),
        f = await fixture(),
        id = identity();
    try {
        await f.controller.create(id, signal());
        const field = cipher(),
            store = new FileWorkspaceStore(root, field, 128);
        const record = f.stored.get(workspaceKey(id))!;
        record.executions = Array.from({ length: 4096 }, () => ({
            id: crypto.randomUUID(),
            digest: "a".repeat(64),
            state: "completed" as const,
            output: null,
            error: null,
        }));
        record.executions.at(-1)!.output = "x".repeat(65536);
        let saved = 0;
        for (; saved < 128; saved++) {
            try {
                await store.save({ ...record, id: saved === 0 ? id.id : crypto.randomUUID() });
            } catch (error) {
                expect(String(error)).toContain("inventory capacity");
                break;
            }
        }
        expect(saved).toBeGreaterThan(1);
        expect(saved).toBeLessThan(128);
        expect(await new FileWorkspaceStore(root, field, 128).load()).toHaveLength(saved);
        await store.save({ ...record, executions: [] });
        await store.save({ ...record, id: crypto.randomUUID() });
        expect(await new FileWorkspaceStore(root, field, 128).load()).toHaveLength(saved + 1);
        const small = new FileWorkspaceStore(join(root, "bounded"), field, 1);
        await small.save({ ...record, executions: [] });
        await expect(small.save({ ...record, id: crypto.randomUUID(), executions: [] })).rejects.toThrow(
            "inventory capacity",
        );
        expect(await small.load()).toHaveLength(1);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
}, 30000);

test("deleted identities survive restart outside the bounded active inventory", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-retired-"));
    try {
        const f = await fixture(),
            id = identity(),
            field = cipher();
        await f.controller.create(id, signal());
        const record = f.stored.get(workspaceKey(id))!;
        const store = new FileWorkspaceStore(root, field, 1);
        await store.save(record);
        await store.save({ ...record, state: "deleted" });
        const restarted = new FileWorkspaceStore(root, field, 1);
        expect(await restarted.load()).toHaveLength(0);
        expect((await restarted.retired(id))?.state).toBe("deleted");
        expect(await restarted.retired({ ...id, owner: "foreign" })).toBeNull();
        await restarted.save({ ...record, id: crypto.randomUUID() });
        expect(await restarted.load()).toHaveLength(1);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
