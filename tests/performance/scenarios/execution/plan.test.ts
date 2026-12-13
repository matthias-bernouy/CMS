import { expect, test } from "bun:test";
import { performanceCapabilityInventory } from "../../capabilities/inventory";
import { executionScenarios } from "./plan";
import type { QueryEnvironment } from "../queries/execute";
test("optional native execution performance never treats an absent fixture as a successful measurement", async () => {
    const inventory = await performanceCapabilityInventory();
    const scenarios = executionScenarios(inventory, "execution-plan-proof");
    expect(
        new Set(scenarios.flatMap((row) => row.definition.obligations.map((obligation) => obligation.target))).size,
    ).toBe(48);
    expect(scenarios.some((row) => row.definition.id.includes("ulvia.cms.agents."))).toBe(false);
    for (const capability of ["conversations.archive", "events.archived"]) {
        expect(
            scenarios.some((row) => row.definition.id.startsWith("execution.ulvia.agents." + capability + ".")),
        ).toBe(true);
    }
    expect(scenarios.some((row) => row.definition.id.includes("ulvia.browser"))).toBe(false);
    // Execution must refuse before accessing any stack when its native fixture is absent.
    const unavailable = {} as QueryEnvironment;
    for (const scenario of scenarios) {
        const result = await scenario.execute(unavailable);
        expect(result.status).toBe("blocked");
        expect(result.measurements).toEqual([]);
    }
});
