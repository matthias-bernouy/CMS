import { expect, test } from "bun:test";
import { fixture, owner } from "./fixture";
test("explicit unbounded host and instance ceilings keep measuring while physical ceilings still refuse", async () => {
    const f = fixture();
    await f.initialize();
    const initial = await f.quotas.usage();
    const host = {
        ...initial.allocation,
        revision: 2,
        limits: { ...initial.allocation.limits, "llm.inputTokens": null },
    };
    await f.quotas.updateAllocation(host, 1);
    await expect(f.quotas.reserve(f.request("still-limited", { "llm.inputTokens": 512000 }))).rejects.toThrow();
    await f.quotas.updatePolicy(
        { ...initial.policy, revision: 2, limits: { ...initial.policy.limits, "llm.inputTokens": null } },
        1,
    );
    for (let i = 0; i < 24; i++) {
        await f.quotas.reserve(f.request(`model-${i}`, { "llm.inputTokens": 512000 }));
        await f.quotas.settle(owner, `model-${i}`, { "llm.inputTokens": 500000 });
    }
    const usage = await f.quotas.usage();
    expect(usage.effectiveLimits["llm.inputTokens"]).toBeNull();
    expect(usage.settled["llm.inputTokens"]).toBe(12000000);
    expect(usage.reserved["llm.inputTokens"]).toBe(0);
    await f.quotas.reserve(f.request("active-a", { "sandbox.active": 1 }));
    await f.quotas.reserve(f.request("active-b", { "sandbox.active": 1 }));
    await expect(f.quotas.reserve(f.request("active-c", { "sandbox.active": 1 }))).rejects.toThrow();
    await expect(
        f.quotas.reserve({
            ...f.request("foreign", { "llm.inputTokens": 1 }),
            owner: { ...owner, instanceId: "foreign" },
        }),
    ).rejects.toThrow();
    await expect(f.quotas.reserve(f.request("invalid", { "llm.inputTokens": null as never }))).rejects.toThrow();
});
test("a tenant cannot disable a host ceiling and zero remains an explicit refusal", async () => {
    const f = fixture();
    await f.initialize();
    const before = await f.quotas.usage();
    await expect(
        f.quotas.updatePolicy(
            { ...before.policy, revision: 2, limits: { ...before.policy.limits, "llm.inputTokens": null } },
            1,
        ),
    ).rejects.toThrow();
    expect(await f.quotas.usage()).toEqual(before);
    await f.quotas.updatePolicy(
        { ...before.policy, revision: 2, limits: { ...before.policy.limits, "llm.inputTokens": 0 } },
        1,
    );
    await expect(f.quotas.reserve(f.request("zero", { "llm.inputTokens": 1 }))).rejects.toThrow();
});
