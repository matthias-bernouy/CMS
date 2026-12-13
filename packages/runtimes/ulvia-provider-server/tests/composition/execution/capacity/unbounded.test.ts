import { expect, test } from "bun:test";
import { ExecutionBudgets } from "../../../../src/runtime/instances/composition/execution/accounting/budgets";
test("unbounded metadata keeps owner, input and policy checks without accumulating reservation tickets", async () => {
    let sourceEnabled = true,
        policyEnabled = true,
        reservations = 0,
        reads = 0;
    const effectiveLimits = {
        "agents.runs": null as number | null,
        "agents.eventBytes": null as number | null,
        "llm.inputTokens": null,
    };
    const budgets = new ExecutionBudgets(
        { collection: () => ({}) } as never,
        {
            siteId: "site",
            installations: { get: async () => ({ installation: { status: sourceEnabled ? "enabled" : "disabled" } }) },
        } as never,
        "instance",
        "provider",
    );
    budgets.quotas.usage = async () => {
        reads++;
        return { allocation: { enabled: true }, policy: { enabled: policyEnabled }, effectiveLimits } as never;
    };
    budgets.quotas.reserve = async () => {
        reservations++;
        return {} as never;
    };
    const source = JSON.stringify(["instance", "site", "installation"]);
    expect(await budgets.hold(source, "run", { "agents.runs": 1 })).toEqual({
        owner: { instanceId: "instance", installationId: "installation" },
        id: "run",
    });
    expect([reads, reservations]).toEqual([1, 0]);
    await expect(budgets.hold(source, "", { "agents.runs": 1 })).rejects.toThrow();
    await expect(
        budgets.hold(JSON.stringify(["foreign", "site", "installation"]), "foreign", { "agents.runs": 1 }),
    ).rejects.toThrow("scope");
    sourceEnabled = false;
    await expect(budgets.hold(source, "revoked", { "agents.runs": 1 })).rejects.toThrow("not enabled");
    expect(reservations).toBe(0);
    sourceEnabled = true;
    expect((await budgets.hold(source, "metered", { "llm.inputTokens": 512000 })).reserved).toBe(true);
    expect(reservations).toBe(1);
    budgets.source = async () => source;
    await budgets.requireUnbounded("agents.eventBytes");
    effectiveLimits["agents.eventBytes"] = 128 * 1024 ** 2;
    await expect(budgets.requireUnbounded("agents.eventBytes")).rejects.toThrow("authorization");
    policyEnabled = false;
    await expect(budgets.hold(source, "disabled", { "agents.runs": 1 })).rejects.toThrow("disabled");
    expect(reservations).toBe(1);
});
