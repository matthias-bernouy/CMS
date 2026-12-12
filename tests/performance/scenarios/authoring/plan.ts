import { conversionScenarios } from "./read/conversion";
import { preparePublicationHistory } from "./read/operations/history";
import { expectBodyRefusal } from "../../harness/clients/refusal";
import { captureScenarios } from "../captures/plan";
import { lifecycleScenarios } from "../lifecycle";
import { scenarioClient } from "../../harness/clients/session";
import { AUTHORING_ARTIFACTS } from "./fixture";
import { prepareAuthoring } from "./recipes";
import { prepareConnection, prepareConnectionRead } from "./connection";
import { withClaimPublisher } from "./ownership";
import { authoringReadScenarios } from "./read/plan";
import { preparePreparationRead } from "./read/preparations";
import type { CapabilityInventory } from "../../capabilities/types";

export function authoringScenarios(inventory: CapabilityInventory, fixture: string) {
    const implementation = inventory.targets.find(
        (target) => !target.retained && target.release.contractId === "ulvia/cms.content",
    )!.release;
    const artifacts = lifecycleScenarios(
        inventory,
        fixture,
        "authoring",
        "ulvia/cms.authoring",
        AUTHORING_ARTIFACTS,
        async (environment, capability, obligation) =>
            prepareAuthoring(
                scenarioClient(inventory, environment.main),
                capability,
                obligation.binding,
                implementation,
                environment.registry.origin,
            ),
    );
    const connections = lifecycleScenarios(
        inventory,
        fixture,
        "authoring-connection",
        "ulvia/cms.authoring",
        ["configure-connection", "disconnect-connection"],
        (environment, capability, obligation) =>
            prepareConnection(scenarioClient(inventory, environment.main), environment, capability, obligation.binding),
    );
    const readers = lifecycleScenarios(
        inventory,
        fixture,
        "authoring-connection-read",
        "ulvia/cms.authoring",
        ["get-connection"],
        (environment, _capability, obligation) =>
            prepareConnectionRead(scenarioClient(inventory, environment.main), environment, obligation.binding),
        ["invalidation"],
    );
    return [
        ...conversionScenarios(inventory, fixture),
        ...captureScenarios(inventory, fixture, "ulvia/cms.authoring"),
        ...artifacts.map((scenario) =>
            scenario.definition.id.includes(".claim-namespace.")
                ? {
                      ...scenario,
                      definition: { ...scenario.definition, version: 2 },
                      execute: (environment: Parameters<typeof scenario.execute>[0]) =>
                          withClaimPublisher(inventory, environment, scenario.definition.id, scenario.execute),
                  }
                : scenario,
        ),
        ...connections,
        ...readers,
        ...authoringReadScenarios(inventory, fixture),
        ...lifecycleScenarios(
            inventory,
            fixture,
            "publication-history",
            "ulvia/cms.authoring",
            ["list-publication-operations"],
            (environment, _capability, obligation) =>
                preparePublicationHistory(
                    scenarioClient(inventory, environment.main),
                    obligation.binding,
                    implementation,
                    obligation.variant,
                    scenarioClient(inventory, { ...environment.main, cookie: environment.registry.cookie }),
                    (input) =>
                        expectBodyRefusal(
                            inventory,
                            environment.main,
                            "ulvia/cms.authoring",
                            "list-publication-operations",
                            input,
                            { ...input, unexpectedPerformanceField: true },
                            400,
                        ),
                ),
            ["nominal", "cold", "warm", "concurrent", "large", "history", "invalidation"],
        ),
        ...lifecycleScenarios(
            inventory,
            fixture,
            "preparation-read",
            "ulvia/cms.authoring",
            ["list-preparations"],
            (environment, _capability, obligation) =>
                preparePreparationRead(
                    scenarioClient(inventory, environment.main),
                    obligation.binding,
                    implementation,
                    obligation.variant,
                ),
            ["large", "history", "invalidation"],
        ),
    ];
}
