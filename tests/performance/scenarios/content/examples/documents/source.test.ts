import { expect, test } from "bun:test";
import { inventoryFixture } from "../../../../fixtures/inventory";
import { publicationCollection } from "../../../repository/resources/collection";
import { exampleSources } from "../resource/source";
import { documentReadScenarios } from "./plan";
import { performanceCapabilityInventory } from "../../../../capabilities/inventory";
import { auditPlan } from "../../../../capabilities/coverage";

test("document performance fixtures admit 64 independent Bloc presentations with translated stable taxonomy", async () => {
    const fixture = await inventoryFixture();
    const id = "performance-unit/fixture-collection-documents";
    const resource = await publicationCollection(
        "performance-unit",
        fixture.target.release,
        exampleSources(id, "1.0.0"),
        { suffix: "documents", documents: true },
    );
    expect(resource.release.protocol).toBe("ulvia-collection/v2");
    expect(resource.release.blocs).toHaveLength(64);
    expect(new Set(resource.release.blocs.map((bloc) => bloc.id)).size).toBe(64);
    expect(resource.release.blocs[0]!.presentation!.html).toHaveLength(64 * 1024);
    for (const bloc of resource.release.blocs) {
        expect(bloc.initialDocument!.html).toContain(bloc.id);
        expect(bloc.presentation!.html).toContain(bloc.id);
        expect(bloc.defaultExample).toBeUndefined();
        expect(bloc.category).toBe("bloc.label");
    }
});
test("every current document reader has concrete performance coverage including omitted-case detection", async () => {
    const inventory = await performanceCapabilityInventory();
    const scenarios = documentReadScenarios(inventory, "unit").map((row) => row.definition);
    const scoped = {
        ...inventory,
        targets: inventory.targets.filter((row) =>
            ["presentations.get", "blocs.catalogue"].includes(row.definition.id),
        ),
        templates: [],
    };
    expect(scenarios).toHaveLength(12);
    expect(auditPlan(scoped, scenarios)).toEqual([]);
    expect(auditPlan(scoped, scenarios.slice(1)).some((row) => row.code === "missing-scenario")).toBe(true);
});
