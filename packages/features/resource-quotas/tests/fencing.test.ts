import { expect, test } from "bun:test";
import { ResourceQuotas } from "@bernouy/resource-quotas";
import { fixture, owner, allocation, policy } from "./fixture";
test("source revocation during a ledger read prevents its CAS mutation", async () => {
    const f = fixture();
    await f.initialize();
    const before = await f.store.get(owner.instanceId);
    let writes = 0;
    const store = {
        get: async (id: string) => {
            const value = await f.store.get(id);
            f.revoke();
            return value;
        },
        insert: f.store.insert.bind(f.store),
        replace: async (revision: number, value: NonNullable<typeof before>) => {
            writes++;
            return f.store.replace(revision, value);
        },
    };
    const quotas = new ResourceQuotas({ ...f.options, store });
    await expect(quotas.reserve(f.request("revoked"))).rejects.toThrow("revoked");
    expect(writes).toBe(0);
    expect(await f.store.get(owner.instanceId)).toEqual(before);
});
test("Control revocation during allocation read prevents its update", async () => {
    const f = fixture();
    await f.initialize();
    const before = await f.store.get(owner.instanceId);
    const store = {
        get: async (id: string) => {
            const value = await f.store.get(id);
            f.denyAdmin();
            return value;
        },
        insert: f.store.insert.bind(f.store),
        replace: f.store.replace.bind(f.store),
    };
    await expect(
        new ResourceQuotas({ ...f.options, store }).updateAllocation({ ...allocation, revision: 2 }, 1),
    ).rejects.toThrow("Control administrator");
    expect(await f.store.get(owner.instanceId)).toEqual(before);
});
test("missing allocation, policy fields or stored admission identity never repair themselves", async () => {
    const f = fixture();
    await expect(f.quotas.reserve(f.request("missing"))).rejects.toThrow("not provisioned");
    await expect(f.quotas.initialize({ ...allocation, limits: {} } as never, policy)).rejects.toThrow();
    expect(await f.store.get(owner.instanceId)).toBe(null);
    await f.initialize();
    await f.quotas.reserve(f.request("valid"));
    const value = (await f.store.get(owner.instanceId))!;
    value.reservations[0]!.epoch = 99;
    let writes = 0;
    const store = {
        get: async () => structuredClone(value),
        insert: f.store.insert.bind(f.store),
        replace: async () => {
            writes++;
            return true;
        },
    };
    await expect(new ResourceQuotas({ ...f.options, store }).usage()).rejects.toThrow("identity");
    expect(writes).toBe(0);
});
test("a faulty store cannot substitute another instance's ledger", async () => {
    const f = fixture();
    await f.initialize();
    const value = (await f.store.get(owner.instanceId))!;
    value.instanceId = "other-instance";
    const store = {
        get: async () => structuredClone(value),
        insert: f.store.insert.bind(f.store),
        replace: f.store.replace.bind(f.store),
    };
    await expect(new ResourceQuotas({ ...f.options, store }).usage()).rejects.toThrow("another instance");
});
test("security disable fences even completed admission retries and retains held resources", async () => {
    const f = fixture();
    await f.initialize();
    const request = f.request("active");
    await f.quotas.reserve(request);
    await f.quotas.updateAllocation({ ...allocation, revision: 2, enabled: false }, 1);
    await expect(f.quotas.reserve(request)).rejects.toThrow("disabled");
    expect((await f.quotas.usage()).reserved["sandbox.active"]).toBe(1);
});
test("usage revoked while persistence is pending cannot expose the ledger", async () => {
    const f = fixture();
    await f.initialize();
    let allowed = true;
    const store = {
        get: async (id: string) => {
            const value = await f.store.get(id);
            allowed = false;
            return value;
        },
        insert: f.store.insert.bind(f.store),
        replace: f.store.replace.bind(f.store),
    };
    const authority = {
        ...f.options.authority,
        usage: async () => {
            if (!allowed) {
                throw new Error("Usage authority revoked");
            }
        },
    };
    await expect(new ResourceQuotas({ ...f.options, authority, store }).usage()).rejects.toThrow("revoked");
});
