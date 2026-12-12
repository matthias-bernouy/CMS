import { conversionOracle } from "./oracle";
import { lifecycleScenarios } from "../../../lifecycle";
import { scenarioClient } from "../../../../harness/clients/session";
import { authoredFixture } from "../../../../fixtures/authored";
import { assertCondition } from "../../../queries/types";
import type { CapabilityInventory } from "../../../../capabilities/types";

export function conversionScenarios(inventory: CapabilityInventory, fixture: string) {
    const implementation = inventory.targets.find(
        (row) => !row.retained && row.release.contractId === "ulvia/cms.content",
    )!.release;
    return lifecycleScenarios(
        inventory,
        fixture,
        "collection-conversion",
        "ulvia/cms.authoring",
        ["convert-collection-sources"],
        async (environment, _capability, obligation, index) => {
            const client = scenarioClient(inventory, environment.main);
            const original = JSON.parse(
                authoredFixture("collection", "conversion-perf", implementation, "source").sourceJson,
            );
            const bloc = original.files.find(
                (file: { path: string }) => file.path.startsWith("blocs/") && file.path.endsWith("/definition.json"),
            );
            const document = original.files.find((file: { path: string }) => file.path.endsWith("/document.html"));
            const seed = JSON.parse(bloc.content);
            const markup = original.files.find(
                (file: { path: string }) => file.path === bloc.path.replace(/definition.json$/, "markup.html"),
            ).content;
            const exampleDefinition = JSON.parse(
                original.files.find(
                    (file: { path: string }) => file.path === `examples/${seed.defaultExample}/definition.json`,
                ).content,
            );
            const count = ["large", "history"].includes(obligation.variant) ? 512 : 1;
            for (let i = 1; i < count; i++) {
                const id = `${seed.id}-${i}`;
                const example = `copy-${i}`;
                original.files.push(
                    {
                        path: `blocs/${id}/definition.json`,
                        content: JSON.stringify({ ...seed, id, examples: [example], defaultExample: example }),
                    },
                    { path: `blocs/${id}/markup.html`, content: markup },
                    {
                        path: `examples/${example}/definition.json`,
                        content: JSON.stringify({ ...exampleDefinition, id: example }),
                    },
                    { path: `examples/${example}/document.html`, content: document.content.replaceAll(seed.id, id) },
                );
            }
            const sourceJson = JSON.stringify(original);
            const input = { sourceJson };
            const assert = conversionOracle(original);
            if (obligation.variant === "invalidation") {
                const changed = {
                    ...input,
                    sourceJson: sourceJson.replaceAll("Created through SDK", `Revision ${index}`),
                };
                assertCondition(
                    (
                        await client(
                            "ulvia/cms.authoring",
                            "convert-collection-sources",
                            obligation.binding,
                            changed,
                            conversionOracle(JSON.parse(changed.sourceJson)),
                        )
                    ).observation.validated,
                    "conversion-fresh-source",
                );
            }
            return {
                async send() {
                    return (
                        await client(
                            "ulvia/cms.authoring",
                            "convert-collection-sources",
                            obligation.binding,
                            input,
                            assert,
                        )
                    ).observation;
                },
                async verify() {
                    assertCondition(JSON.stringify(original) === sourceJson, "conversion-mutated-source");
                    const refused = await client(
                        "ulvia/cms.authoring",
                        "convert-collection-sources",
                        obligation.binding,
                        { sourceJson: "{}" },
                    );
                    assertCondition(refused.observation.status === 422, "conversion-invalid-snapshot");
                },
            };
        },
        ["nominal", "cold", "warm", "concurrent", "large", "history", "invalidation"],
    );
}
