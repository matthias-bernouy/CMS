import { test, expect } from "bun:test";
import { mkdtemp, mkdir, rename, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../backend/store";
import type { Conversation } from "../backend/types";
const conversation = (): Conversation => ({
    id: crypto.randomUUID(),
    owner: "owner-a",
    title: "Test",
    scope: { mode: "instance" },
    messages: [],
    runs: [],
    createdAt: new Date().toISOString(),
});
async function fixture() {
    const root = await mkdtemp(join(tmpdir(), "agent-store-test-"));
    const store = new Store(root);
    await store.load();
    return { root, store, cleanup: () => rm(root, { recursive: true, force: true }) };
}
test("durable saves serialize and ownership never exposes another conversation", async () => {
    const f = await fixture();
    try {
        const item = conversation();
        await f.store.update(() => {
            f.store.state.conversations.push(item);
        });
        await Promise.all([
            f.store.update(() => {
                item.title = "First";
            }),
            f.store.update(() => {
                item.title = "Second";
            }),
        ]);
        expect(() => f.store.owned(item.id, "owner-b")).toThrow("not found");
        const reopened = new Store(f.root);
        await reopened.load();
        expect(reopened.owned(item.id, "owner-a").title).toBe("Second");
        expect(await readdir(f.root)).toEqual(["conversations.json"]);
    } finally {
        await f.cleanup();
    }
});
test("an unchanged refusal does not poison subsequent saves", async () => {
    const f = await fixture();
    try {
        await expect(
            f.store.update(() => {
                throw new Error("Busy");
            }),
        ).rejects.toThrow("Busy");
        await f.store.update(() => {
            f.store.state.conversations.push(conversation());
        });
        expect(f.store.state.conversations).toHaveLength(1);
    } finally {
        await f.cleanup();
    }
});
test("partial in-memory mutation fences reads and queued dispatch until recovery", async () => {
    const f = await fixture();
    try {
        const first = f.store.update(() => {
            f.store.state.conversations.push(conversation());
            throw new Error("Interrupted");
        });
        let dispatched = false;
        const second = f.store.update(() => {
            dispatched = true;
        });
        await expect(first).rejects.toThrow("Interrupted");
        await expect(second).rejects.toThrow("recovery");
        expect(dispatched).toBe(false);
        expect(() => f.store.state).toThrow("recovery");
        const recovered = new Store(f.root);
        await recovered.load();
        expect(recovered.state.conversations).toHaveLength(0);
    } finally {
        await f.cleanup();
    }
});
test("failed disk publication prevents queued work and removes temporary files", async () => {
    const f = await fixture();
    try {
        await rename(join(f.root, "conversations.json"), join(f.root, "previous.json"));
        await mkdir(join(f.root, "conversations.json"));
        const first = f.store.update(() => {
            f.store.state.conversations.push(conversation());
        });
        let dispatched = false;
        const next = f.store.update(() => {
            dispatched = true;
        });
        await expect(first).rejects.toThrow();
        await expect(next).rejects.toThrow("recovery");
        expect(dispatched).toBe(false);
        expect((await readdir(f.root)).some((name) => name.endsWith(".tmp"))).toBe(false);
        expect((await Bun.file(join(f.root, "previous.json")).json()).conversations).toHaveLength(0);
    } finally {
        await f.cleanup();
    }
});
