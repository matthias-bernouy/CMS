import { expect, test } from "bun:test";
import { InMemorySourceDelegationStore } from "cms-gateway/access/sources/default-implementation/memory";
import { sourceDelegationHash, SOURCE_DELEGATION_LIMITS } from "cms-gateway/access/sources/core/records";
import { delegationFixture, ticket, NOW } from "./fixture";

test("native root stores fence tenants, reject invalid mutations and close only the owning request", async () => {
    const f = await delegationFixture();
    const store = new InMemorySourceDelegationStore(f.scope);
    expect(await store.create(f.record, NOW)).toBe(true);
    expect(await store.create(f.record, NOW)).toBe(false);
    for (const patch of [{ instanceId: "foreign-cms" }, { siteId: "foreign-site" }]) {
        await expect(store.get({ ...f.reference, ...patch }, NOW)).rejects.toThrow();
        await expect(store.consume({ ...f.reference, ...patch }, NOW, 1)).rejects.toThrow();
        await expect(store.close({ ...f.reference, ...patch }, f.record.requestId)).rejects.toThrow();
        await expect(store.create({ ...f.record, ...patch }, NOW)).rejects.toThrow();
    }
    for (const bytes of [-1, Number.NaN, Number.MAX_SAFE_INTEGER]) {
        expect(await store.consume(f.reference, NOW, bytes)).toBe(false);
    }
    expect(await store.get(f.reference, NOW)).toEqual(f.record);
    expect(Object.isFrozen(await store.get(f.reference, NOW))).toBe(true);
    await store.close(f.reference, crypto.randomUUID());
    expect(await store.get(f.reference, NOW)).not.toBeNull();
    await store.close(f.reference, f.record.requestId);
    expect(await store.get(f.reference, NOW)).toBeNull();
    expect(await store.consume(f.reference, NOW, 1)).toBe(false);
});

test("native memory quotas atomically bound concurrent calls and byte volume", async () => {
    const f = await delegationFixture();
    for (const byteQuota of [false, true]) {
        const store = new InMemorySourceDelegationStore(f.scope);
        await store.create(f.record, NOW);
        const results = await Promise.all(
            Array.from({ length: 33 }, () => store.consume(f.reference, NOW, byteQuota ? 1024 * 1024 : 0)),
        );
        expect(results.filter(Boolean)).toHaveLength(byteQuota ? 4 : 32);
        expect(await store.get(f.reference, NOW - 1)).toBeNull();
        expect(await store.consume(f.reference, NOW - 1, 0)).toBe(false);
        expect(await store.get(f.reference, f.record.expiresAt)).toBeNull();
        expect(await store.consume(f.reference, f.record.expiresAt, 0)).toBe(false);
    }
});

test("native memory roots bound retained records and reclaim expired leases", async () => {
    const f = await delegationFixture();
    const store = new InMemorySourceDelegationStore(f.scope);
    for (let index = 0; index < SOURCE_DELEGATION_LIMITS.activeRoots; index++) {
        expect(await store.create({ ...f.record, hash: sourceDelegationHash(ticket(index)) }, NOW)).toBe(true);
    }
    const hash = sourceDelegationHash(ticket(1000));
    expect(await store.create({ ...f.record, hash }, NOW)).toBe(false);
    expect(
        await store.create({ ...f.record, hash, createdAt: NOW + 15_000, expiresAt: NOW + 30_000 }, NOW + 15_000),
    ).toBe(true);
    expect(await store.get(f.reference, NOW + 15_000)).toBeNull();
});
