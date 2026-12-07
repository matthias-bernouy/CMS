import { expect, test } from "bun:test";
import { performanceCapabilityInventory } from "../../../../capabilities/inventory";
import { auditPlan, coverageMatrix } from "../../../../capabilities/coverage";
import { assessmentScenarios } from "../../../plan";

test("publication discovery and indexing edits have every required exact binding and workload without claiming measurements", async () => {
    const inventory = await performanceCapabilityInventory();
    const scoped = {
        ...inventory,
        targets: inventory.targets.filter(
            (row) =>
                !row.retained && ["list-publication-operations", "pages.update-indexing"].includes(row.definition.id),
        ),
        templates: [],
    };
    expect(scoped.targets).toHaveLength(2);
    const definitions = assessmentScenarios(inventory, "feedback-plan")
        .map(({ definition }) => definition)
        .filter((row) => row.obligations.every((item) => scoped.targets.some((target) => target.key === item.target)));
    expect(auditPlan(scoped, definitions)).toEqual([]);
    expect(definitions).toHaveLength(13);
    expect(coverageMatrix(scoped, definitions, []).every((row) => row.status === "unattempted")).toBe(true);
});
