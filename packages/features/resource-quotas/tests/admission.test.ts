import { expect, test } from "bun:test";
import { ResourceQuotas } from "@bernouy/resource-quotas";
import { fixture, owner, allocation, policy } from "./fixture";
test("concurrent Providers cannot oversubscribe shared instance slots or memory", async () => {
    const f = fixture();
    await f.initialize();
    const workers = Array.from({ length: 8 }, () => new ResourceQuotas(f.options));
    const results = await Promise.allSettled(
        workers.map((worker, index) =>
            worker.reserve({ ...f.request(`run-${index}`), owner: { ...owner, installationId: `provider-${index}` } }),
        ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    expect((await f.quotas.usage()).reserved["sandbox.active"]).toBe(2);
    expect((await f.quotas.usage()).reserved["sandbox.memoryBytes"]).toBe(1024);
});
test("idempotence retains one reservation while changed intent refuses unchanged", async () => {
    const f = fixture();
    await f.initialize();
    const request = f.request("same");
    const first = await f.quotas.reserve(request);
    expect(await f.quotas.reserve(request)).toEqual(first);
    const before = await f.store.get(owner.instanceId);
    await expect(f.quotas.reserve({ ...request, amounts: { "sandbox.active": 2 } })).rejects.toThrow("intent changed");
    expect(await f.store.get(owner.instanceId)).toEqual(before);
});
test("reservation IDs are private to the verified source installation", async () => {
    const f = fixture();
    await f.initialize();
    await f.quotas.reserve(f.request("shared-id"));
    const other = { ...owner, installationId: "provider-b" };
    expect(await f.quotas.settle(other, "shared-id", {})).toBe(false);
    expect(await f.quotas.settle(other, "missing", {})).toBe(false);
    expect((await f.quotas.usage()).reserved["sandbox.active"]).toBe(1);
    await f.quotas.reserve({ ...f.request("shared-id"), owner: other });
    expect((await f.quotas.usage()).reserved["sandbox.active"]).toBe(2);
});
test("another instance is refused before a storage read", async () => {
    const f = fixture();
    await f.initialize();
    let reads = 0;
    const store = {
        ...f.store,
        get: async () => {
            reads++;
            return null;
        },
        insert: f.store.insert.bind(f.store),
        replace: f.store.replace.bind(f.store),
    };
    const scoped = new ResourceQuotas({ ...f.options, store });
    await expect(
        scoped.reserve({ ...f.request("foreign"), owner: { ...owner, instanceId: "instance-b" } }),
    ).rejects.toThrow("not found");
    expect(reads).toBe(0);
});
test("a local administrator cannot raise its instance policy above Control allocation", async () => {
    const f = fixture();
    await f.initialize();
    const before = await f.store.get(owner.instanceId);
    await expect(
        f.quotas.updatePolicy({ ...policy, revision: 2, limits: { ...policy.limits, "sandbox.active": 3 } }, 1),
    ).rejects.toThrow("exceeds");
    expect(await f.store.get(owner.instanceId)).toEqual(before);
    f.denyAdmin();
    await expect(f.quotas.updateAllocation({ ...allocation, revision: 2 }, 1)).rejects.toThrow("Control administrator");
});
test("lowered allocation drains held capacity without deleting it and stops new growth", async () => {
    const f = fixture();
    await f.initialize();
    await f.quotas.reserve(f.request("running"));
    await f.quotas.updateAllocation(
        { ...allocation, revision: 2, limits: { ...allocation.limits, "sandbox.active": 0 } },
        1,
    );
    await expect(f.quotas.reserve(f.request("new"))).rejects.toThrow("exceeded");
    expect((await f.quotas.usage()).reserved["sandbox.active"]).toBe(1);
    expect(await f.quotas.settle(owner, "running", {})).toBe(true);
    expect((await f.quotas.usage()).reserved["sandbox.active"]).toBe(0);
});
test("revoked callers cannot reuse reservations or change the ledger", async () => {
    const f = fixture();
    await f.initialize();
    const request = f.request("existing");
    await f.quotas.reserve(request);
    const before = await f.store.get(owner.instanceId);
    f.revoke();
    await expect(f.quotas.reserve(request)).rejects.toThrow("revoked");
    expect(await f.store.get(owner.instanceId)).toEqual(before);
});
