import { expect, test } from "bun:test";
import { fixture, owner, allocation } from "./fixture";
test("a deadline or expired worker lease never releases capacity by itself", async () => {
    const f = fixture();
    await f.initialize();
    await f.quotas.reserve(f.request("worker"));
    f.now(Date.UTC(2028, 0, 1));
    expect((await f.quotas.usage()).reserved["sandbox.active"]).toBe(1);
    f.unconfirmed();
    await expect(f.quotas.settle(owner, "worker", {})).rejects.toThrow("termination is not confirmed");
    expect((await f.quotas.usage()).reserved["sandbox.active"]).toBe(1);
});
test("lost upstream usage remains outstanding until explicit confirmed settlement", async () => {
    const f = fixture();
    await f.initialize();
    await f.quotas.reserve({
        ...f.request("model", { "llm.inputTokens": 100, "llm.outputTokens": 50, "llm.costMicrounits": 30 }),
        currency: "USD",
    });
    await f.quotas.markUnknown(owner, "model");
    const pending = await f.quotas.usage();
    expect(pending.unresolved).toBe(true);
    expect(pending.reserved["llm.costMicrounits"]).toBe(30);
    f.now(Date.UTC(2026, 1, 1));
    expect((await f.store.get(owner.instanceId))?.reservations).toHaveLength(1);
    await f.quotas.settle(
        owner,
        "model",
        { "llm.inputTokens": 90, "llm.outputTokens": 40, "llm.costMicrounits": 20 },
        "USD",
    );
    const settled = await f.store.get(owner.instanceId);
    expect(settled?.periods[0]?.used["llm.costMicrounits"]).toBe(20);
    expect((await f.quotas.usage()).unresolved).toBe(false);
});

test("settlement charges actual overage once and blocks further period admission", async () => {
    const f = fixture();
    await f.initialize();
    const request = f.request("model", { "llm.inputTokens": 100, "llm.outputTokens": 50 });
    await f.quotas.reserve(request);
    expect(await f.quotas.settle(owner, "model", { "llm.inputTokens": 1200, "llm.outputTokens": 20 })).toBe(true);
    expect(await f.quotas.settle(owner, "model", { "llm.inputTokens": 1200 })).toBe(false);
    expect((await f.quotas.usage()).settled["llm.inputTokens"]).toBe(1200);
    await expect(f.quotas.reserve(f.request("next", { "llm.inputTokens": 1 }))).rejects.toThrow("exceeded");
});
test("monthly rollover keeps unresolved old-period accounting and global occupancy", async () => {
    const f = fixture();
    await f.initialize();
    await f.quotas.reserve(f.request("january", { "llm.inputTokens": 100, "sandbox.active": 1 }));
    await f.quotas.markUnknown(owner, "january");
    f.now(Date.UTC(2026, 1, 1));
    await f.quotas.reserve(f.request("february", { "llm.inputTokens": 10 }));
    const current = await f.quotas.usage();
    expect(current.reserved["llm.inputTokens"]).toBe(10);
    expect(current.reserved["sandbox.active"]).toBe(1);
    expect(current.unresolved).toBe(true);
    await f.quotas.settle(owner, "january", { "llm.inputTokens": 80 });
    const ledger = await f.store.get(owner.instanceId);
    expect(ledger?.periods.find((item) => item.key === "2026-01")?.used["llm.inputTokens"]).toBe(80);
    expect((await f.quotas.usage()).settled["llm.inputTokens"]).toBe(0);
});
test("mixed currency, forged dimensions, missing persisted fields and clock regression refuse", async () => {
    const f = fixture();
    await f.initialize();
    await expect(
        f.quotas.reserve({ ...f.request("eur", { "llm.costMicrounits": 1 }), currency: "EUR" }),
    ).rejects.toThrow("Mixed");
    await expect(f.quotas.reserve({ ...f.request("forged"), amounts: { unknown: 1 } as never })).rejects.toThrow(
        "Invalid quota",
    );
    await expect(f.quotas.updateAllocation({ ...allocation, revision: 2, currency: "EUR" }, 1)).rejects.toThrow(
        "cannot change",
    );
    f.now(Date.UTC(2025, 0, 1));
    await expect(f.quotas.reserve(f.request("past"))).rejects.toThrow("clock moved");
});
