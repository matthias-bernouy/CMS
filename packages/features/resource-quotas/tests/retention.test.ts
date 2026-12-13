import { expect, test } from "bun:test";
import { fixture, owner, allocation } from "./fixture";
test("metering atomically releases compute while preserving admitted retained bytes exactly once", async () => {
    const f = fixture();
    await f.initialize();
    await f.quotas.reserve(f.request("job", { "llm.active": 1, "llm.inputTokens": 100, "llm.eventBytes": 200 }));
    expect(await f.quotas.settleRetaining(owner, "job", { "llm.inputTokens": 75 }, { "llm.eventBytes": 180 })).toBe(
        true,
    );
    expect(await f.quotas.settleRetaining(owner, "job", { "llm.inputTokens": 75 }, { "llm.eventBytes": 180 })).toBe(
        false,
    );
    const usage = await f.quotas.usage();
    expect(usage.reserved["llm.active"]).toBe(0);
    expect(usage.reserved["llm.inputTokens"]).toBe(0);
    expect(usage.settled["llm.inputTokens"]).toBe(75);
    expect(usage.reserved["llm.eventBytes"]).toBe(180);
    expect((await f.store.get(owner.instanceId))?.reservations.map((value) => value.id)).toEqual(["job:retained"]);
});
test("retention cannot increase occupancy, retain period credits or use foreign ownership", async () => {
    const f = fixture();
    await f.initialize();
    await f.quotas.reserve(f.request("job", { "llm.active": 1, "llm.inputTokens": 100, "llm.eventBytes": 200 }));
    const before = await f.store.get(owner.instanceId);
    for (const retained of [{ "llm.eventBytes": 201 }, { "llm.inputTokens": 1 }]) {
        await expect(f.quotas.settleRetaining(owner, "job", {}, retained)).rejects.toThrow("subset");
    }
    expect(await f.store.get(owner.instanceId)).toEqual(before);
    expect(await f.quotas.settleRetaining({ ...owner, installationId: "other-provider" }, "job", {}, {})).toBe(false);
    expect((await f.quotas.usage()).reserved["llm.active"]).toBe(1);
    f.unconfirmed();
    await expect(f.quotas.settleRetaining(owner, "job", {}, {})).rejects.toThrow("termination is not confirmed");
});
test("lowering an allocation still permits release of completed compute without admitting extra storage", async () => {
    const f = fixture();
    await f.initialize();
    await f.quotas.reserve(f.request("job", { "llm.active": 1, "llm.eventBytes": 200 }));
    await f.quotas.updateAllocation(
        { ...allocation, revision: 2, limits: { ...allocation.limits, "llm.eventBytes": 100 } },
        1,
    );
    await f.quotas.settleRetaining(owner, "job", {}, { "llm.eventBytes": 180 });
    expect((await f.quotas.usage()).reserved["llm.active"]).toBe(0);
    await expect(f.quotas.reserve(f.request("next", { "llm.eventBytes": 1 }))).rejects.toThrow("exceeded");
});

test("consolidation preserves every retained byte and metered token while bounding reservation count", async () => {
    const f = fixture();
    await f.initialize();
    for (const id of ["one", "two"]) {
        await f.quotas.reserve(f.request(id, { "llm.inputTokens": 10, "llm.eventBytes": 100 }));
        await f.quotas.settleRetaining(owner, id, { "llm.inputTokens": 7 }, { "llm.eventBytes": 100 });
    }
    const before = await f.quotas.usage();
    expect(await f.quotas.consolidateRetained(owner, ["one:retained", "two:retained"], "evidence")).toBe(true);
    expect(await f.quotas.consolidateRetained(owner, ["one:retained", "two:retained"], "evidence")).toBe(false);
    const after = await f.quotas.usage();
    expect(after.reserved).toEqual(before.reserved);
    expect(after.settled).toEqual(before.settled);
    expect((await f.store.get(owner.instanceId))?.reservations).toHaveLength(1);
    f.unconfirmed();
    await expect(f.quotas.consolidateRetained(owner, ["evidence"], "other")).rejects.toThrow(
        "termination is not confirmed",
    );
});
test("consolidation refuses unknown resources, period credits, invalid inputs and foreign instances without changing state", async () => {
    const f = fixture();
    await f.initialize();
    await f.quotas.reserve(f.request("unknown", { "llm.eventBytes": 20 }));
    await f.quotas.markUnknown(owner, "unknown");
    const before = await f.store.get(owner.instanceId);
    await expect(f.quotas.consolidateRetained(owner, ["unknown"], "target")).rejects.toThrow("known retained");
    await expect(f.quotas.consolidateRetained(owner, ["unknown", "unknown"], "target")).rejects.toThrow("Invalid");
    await expect(
        f.quotas.consolidateRetained({ ...owner, instanceId: "foreign" }, ["unknown"], "target"),
    ).rejects.toThrow("not found");
    expect(await f.store.get(owner.instanceId)).toEqual(before);
    expect(await f.quotas.consolidateRetained({ ...owner, installationId: "foreign" }, ["unknown"], "target")).toBe(
        false,
    );
    await f.quotas.reserve(f.request("period", { "llm.inputTokens": 10 }));
    const current = await f.store.get(owner.instanceId);
    await expect(f.quotas.consolidateRetained(owner, ["period"], "target")).rejects.toThrow("known retained");
    expect(await f.store.get(owner.instanceId)).toEqual(current);
});
