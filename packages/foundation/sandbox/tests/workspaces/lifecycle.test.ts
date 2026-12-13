import { expect, test } from "bun:test";
import { WorkspaceController, workspaceKey } from "../../src/exports/workspaces";
import { fixture, identity, signal } from "./fixture";
test("cancelled creation and resume admissions fence delayed commands without discarding a saved workspace", async () => {
    const f = await fixture(),
        neverCreated = identity(),
        saved = identity();
    expect((await f.controller.cancelCreate(neverCreated)).state).toBe("deleted");
    expect((await f.controller.create(neverCreated, signal())).state).toBe("deleted");
    expect(f.calls.opens).toBe(0);
    await f.controller.create(saved, signal());
    await f.controller.suspend(saved, 1, signal());
    const cancelled = await f.controller.cancelTransition(saved, "resume", 1);
    expect(cancelled.state).toBe("suspended");
    expect(cancelled.incarnation).toBe(2);
    await expect(f.controller.resume(saved, 1, signal())).rejects.toThrow("STALE_TARGET");
    expect((await f.controller.resume(saved, 2, signal())).incarnation).toBe(3);
    expect(f.calls.opens).toBe(2);
});
test("workspace identity is owner-bound and reads cannot wake or renew idle time", async () => {
    const f = await fixture(),
        id = identity();
    await f.controller.create(id, signal());
    expect(() => f.controller.get({ ...id, owner: "instance-b/provider-a" })).toThrow("NOT_FOUND");
    expect(() => f.controller.get({ ...id, owner: "instance-a/provider-b" })).toThrow("NOT_FOUND");
    f.advance(900000);
    expect(f.controller.get(id).state).toBe("active");
    await f.controller.tick(signal());
    expect(f.controller.get(id)).toMatchObject({ state: "suspended", savedGeneration: 1 });
    expect(f.calls.opens).toBe(1);
    const reopened = await WorkspaceController.open(f.options);
    expect(reopened.get(id).state).toBe("suspended");
    expect(f.calls.opens).toBe(1);
    const resumed = await reopened.resume(id, 1, signal());
    expect(resumed).toMatchObject({ state: "active", incarnation: 2 });
    await expect(reopened.suspend(id, 1, signal())).rejects.toThrow("STALE_TARGET");
});
test("per-owner and global limits survive concurrent admission without booting refused work", async () => {
    const f = await fixture(),
        a = identity(),
        b = identity();
    const results = await Promise.allSettled([f.controller.create(a, signal()), f.controller.create(b, signal())]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(f.calls.opens).toBe(1);
    const first = f.controller.list(a.owner, null, 2).items[0]!;
    await f.controller.suspend({ owner: a.owner, id: first.id }, 1, signal());
    const next = first.id === a.id ? b : a;
    await f.controller.create(next, signal());
    await f.controller.suspend(next, 1, signal());
    await expect(f.controller.create(identity(), signal())).rejects.toThrow("QUOTA_EXCEEDED");
    expect(f.calls.opens).toBe(2);
});
test("a failed snapshot or unknown stop retains a failed visible environment and cannot restore old data", async () => {
    const f = await fixture(),
        id = identity();
    await f.controller.create(id, signal());
    f.fail.stop = true;
    await expect(f.controller.suspend(id, 1, signal())).rejects.toThrow("Physical stop");
    expect(f.controller.get(id)).toMatchObject({ state: "failed", savedGeneration: 1 });
    expect(f.live.has(workspaceKey(id))).toBe(true);
    await expect(f.controller.resume(id, 1, signal())).rejects.toThrow("RECOVERY_REQUIRED");
    await expect(f.controller.create(identity(), signal())).rejects.toThrow("QUOTA_EXCEEDED");
    f.fail.stop = false;
    await f.controller.remove(id, 1, f.controller.get(id).revision);
    expect(f.controller.get(id).state).toBe("deleted");
    expect(f.calls.removes).toBe(1);
});
test("restart never pretends that an interrupted active environment was safely suspended", async () => {
    const f = await fixture(),
        id = identity();
    await f.controller.create(id, signal());
    const reopened = await WorkspaceController.open(f.options);
    expect(reopened.get(id)).toMatchObject({ state: "failed", failure: "HOST_RESTART_REQUIRES_RECOVERY" });
    await expect(reopened.resume(id, 1, signal())).rejects.toThrow("RECOVERY_REQUIRED");
    expect(f.calls.opens).toBe(1);
});
test("two simultaneous resumes admit one new incarnation and expired storage is physically removed", async () => {
    const f = await fixture(),
        id = identity();
    await f.controller.create(id, signal());
    await f.controller.suspend(id, 1, signal());
    const attempts = await Promise.allSettled([
        f.controller.resume(id, 1, signal()),
        f.controller.resume(id, 1, signal()),
    ]);
    expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(f.calls.opens).toBe(2);
    await f.controller.suspend(id, 2, signal());
    f.advance(31 * 86400000);
    await f.controller.tick(signal());
    expect(f.controller.get(id).state).toBe("deleted");
    expect(f.controller.list(id.owner, null, 50).items).toHaveLength(0);
});
test("workspace deletion refuses a revision observed before newer execution without stopping compute", async () => {
    const f = await fixture(),
        id = identity();
    const initial = await f.controller.create(id, signal());
    await f.controller.execute(id, 1, crypto.randomUUID(), "new source", async () => null, signal());
    await expect(f.controller.remove(id, 1, initial.revision)).rejects.toThrow("STALE_TARGET");
    expect(f.controller.get(id).state).toBe("active");
    expect(f.calls.stops).toBe(0);
    expect(f.calls.removes).toBe(0);
    const current = f.controller.get(id);
    await f.controller.remove(id, 1, current.revision);
    expect((await f.controller.remove(id, 1, current.revision)).state).toBe("deleted");
});

test("metadata reads publish committed revisions while lifecycle persistence is pending", async () => {
    const f = await fixture(),
        id = identity();
    const initial = await f.controller.create(id, signal());
    const save = f.options.store.save;
    let release!: () => void, entered!: () => void;
    const pending = new Promise<void>((resolve) => {
        release = resolve;
    });
    const started = new Promise<void>((resolve) => {
        entered = resolve;
    });
    f.options.store.save = async (record) => {
        entered();
        await pending;
        await save(record);
    };
    const suspending = f.controller.suspend(id, 1, signal());
    await started;
    expect(f.controller.get(id)).toEqual(initial);
    expect(f.controller.list(id.owner, null, 20).items).toEqual([initial]);
    release();
    await suspending;
    expect(f.controller.get(id).state).toBe("suspended");
});

test("forced shutdown fences active compute even while an operation is waiting", async () => {
    const f = await fixture(),
        id = identity();
    await f.controller.create(id, signal());
    let release!: () => void, entered!: () => void;
    const started = new Promise<void>((resolve) => {
        entered = resolve;
    });
    f.options.driver.execute = async () => {
        entered();
        await new Promise<void>((resolve) => {
            release = resolve;
        });
        return "late";
    };
    const execution = f.controller.execute(id, 1, crypto.randomUUID(), "wait", async () => null, signal());
    await started;
    await expect(f.controller.close(signal())).rejects.toThrow("requires recovery");
    expect(f.live.size).toBe(0);
    expect(f.controller.status().ready).toBe(false);
    release();
    await expect(execution).rejects.toThrow("BUSY");
    expect((await WorkspaceController.open(f.options)).get(id).state).toBe("failed");
});

test("persistent workspaces survive more than a year, worker restart and retired expiry without waking or changing owner", async () => {
    const f = await fixture(),
        id = identity();
    await f.controller.create(id, signal());
    await f.controller.suspend(id, 1, signal());
    const saved = structuredClone(f.stored.get(workspaceKey(id))!.snapshot);
    f.options.limits = { ...f.options.limits, retentionMilliseconds: 0 };
    f.advance(400 * 86400000);
    const reopened = await WorkspaceController.open(f.options);
    await reopened.tick(signal());
    expect(reopened.get(id)).toMatchObject({ state: "suspended", expiresAt: 0 });
    expect(reopened.list(id.owner, null, 10).items[0]?.expiresAt).toBe(0);
    expect(f.calls.removes).toBe(0);
    expect(f.calls.opens).toBe(1);
    expect(() => reopened.get({ ...id, owner: "other-instance/provider" })).toThrow("NOT_FOUND");
    expect(await reopened.resume(id, 1, signal())).toMatchObject({ state: "active", incarnation: 2, expiresAt: 0 });
    expect(f.stored.get(workspaceKey(id))!.snapshot).toEqual(saved);
    await expect(
        reopened.execute(id, 1, crypto.randomUUID(), "old channel", async () => null, signal()),
    ).rejects.toThrow("STALE_TARGET");
    await reopened.suspend(id, 2, signal());
    expect(reopened.get(id).expiresAt).toBe(0);
    f.advance(400 * 86400000);
    await reopened.tick(signal());
    expect(reopened.get(id).state).toBe("suspended");
});
