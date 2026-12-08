import { lifecycleScenarios } from "../lifecycle";
import { requiredVariants } from "../../capabilities/policies";
import { prepareMonitoring } from "./recipe";
import type { CapabilityInventory } from "../../capabilities/types";

export function monitoringScenarios(inventory: CapabilityInventory, fixture: string) {
    return inventory.targets
        .filter((target) => !target.retained && target.release.contractId === "ulvia/cms.monitoring")
        .flatMap((target) =>
            lifecycleScenarios(
                inventory,
                fixture,
                "monitoring",
                "ulvia/cms.monitoring",
                [target.definition.id],
                (environment, id, obligation) => prepareMonitoring(inventory, environment, id, obligation.variant),
                requiredVariants(target),
            ),
        );
}
