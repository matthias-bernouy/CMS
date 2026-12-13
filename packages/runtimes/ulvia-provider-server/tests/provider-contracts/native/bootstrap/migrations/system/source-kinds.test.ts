import { expect, test } from "bun:test";
import { compileOfficialFeatures, readHistoricalContracts } from "@bernouy/ulvia-provider/build";
import { compareContractReleases } from "@bernouy/ulvia-sources/language/compatibility";
import { priorSourceKinds } from "../../../../../../src/maintenance/system/predecessor/sourceKinds";
import { priorSearchFields } from "../../../../../../src/maintenance/system/predecessor/searchFields";

test("the offline Source epoch review accounts for catalogue kinds without masking other schema changes", async () => {
    const compiled = await compileOfficialFeatures();
    const current = compiled.contracts.find(({ release }) => release.contractId === "ulvia/cms.authoring")!.release;
    const reviewed = priorSourceKinds(current.capabilities);
    const snapshot = reviewed.find(({ id }) => id === "get-source-snapshot")!;
    expect(snapshot).toHaveProperty("input.properties.kind.enum", [
        "collection",
        "contract",
        "provider-manifest",
        "workflow",
    ]);
    expect(current.capabilities.find(({ id }) => id === snapshot.id)!).toHaveProperty("input.properties.kind.enum", [
        "collection",
        "source",
        "workflow",
    ]);
    expect(reviewed.find(({ id }) => id === "publish-source")!).toHaveProperty("output.properties.kind.enum", [
        "source",
    ]);

    const historical = (await readHistoricalContracts()).filter(
        ({ release }) => release.contractId === current.contractId,
    );
    expect(historical.length).toBeGreaterThan(0);
    for (const { release: previous } of historical) {
        const kept = previous.capabilities
            .filter(({ id }) => current.capabilities.some((capability) => capability.id === id))
            .map((capability) => ({
                ...capability,
                bindings: capability.bindings.filter(({ transport }) => transport === "http"),
            }));
        const report = compareContractReleases(
            { ...previous, capabilities: kept },
            { ...current, capabilities: reviewed },
        );
        expect(report.consumerCompatible).toBe(true);
    }

    const changed = current.capabilities.map((capability) =>
        capability.id === snapshot.id
            ? { ...capability, input: { ...capability.input, required: [...capability.input.required!, "unexpected"] } }
            : capability,
    );
    expect(
        compareContractReleases(
            { ...current, capabilities: reviewed },
            { ...current, capabilities: priorSourceKinds(changed) },
        ).consumerCompatible,
    ).toBe(false);
});

test("the offline kind conversion refuses to hide unknown catalogue categories", async () => {
    const current = (await compileOfficialFeatures()).contracts.find(
        ({ release }) => release.contractId === "ulvia/cms.authoring",
    )!.release.capabilities;
    const changed = current.map((capability) =>
        capability.id === "get-source-snapshot"
            ? {
                  ...capability,
                  input: {
                      ...capability.input,
                      properties: {
                          ...capability.input.properties,
                          kind: { type: "string" as const, maxLength: 32, enum: ["collection", "source", "unknown"] },
                      },
                  },
              }
            : capability,
    );
    expect(priorSourceKinds(changed).find(({ id }) => id === "get-source-snapshot")!.input).toEqual(
        changed.find(({ id }) => id === "get-source-snapshot")!.input,
    );
});

test("the offline search review preserves field constraints and never renames unrelated capabilities", async () => {
    const current = (await compileOfficialFeatures()).contracts.find(
        ({ release }) => release.contractId === "ulvia/repository",
    )!.release;
    const reviewed = priorSearchFields(priorSourceKinds(current.capabilities));
    const search = reviewed.find(({ id }) => id === "catalogue-search")!;
    expect(search).toHaveProperty("input.properties.contractId.maxLength", 193);
    expect(search).toHaveProperty("output.properties.results.items.properties.contractIds.maxItems", 128);
    expect(search).toHaveProperty("output.properties.results.items.required", expect.arrayContaining(["contractIds"]));
    const narrowed = current.capabilities.map((capability) =>
        capability.id === search.id
            ? {
                  ...capability,
                  input: {
                      ...capability.input,
                      properties: {
                          ...capability.input.properties,
                          sourceId: { type: "string" as const, maxLength: 1 },
                      },
                  },
              }
            : capability,
    );
    expect(
        compareContractReleases(
            { ...current, capabilities: reviewed },
            { ...current, capabilities: priorSearchFields(priorSourceKinds(narrowed)) },
        ).consumerCompatible,
    ).toBe(false);
    const unrelated = { ...current.capabilities.find(({ id }) => id === search.id)!, id: "unrelated-search" };
    expect(priorSearchFields([unrelated])).toEqual([unrelated]);
});
