import { budgetFor, loadPolicy, requiredVariants } from "../../capabilities/policies";
import { sampleScenario } from "../../harness/execution/samples";
import type { CapabilityInventory, ScenarioDefinition } from "../../capabilities/types";
import type { QueryEnvironment } from "../queries/execute";
const contracts = new Set(["ulvia/agents", "ulvia/agents.operator", "ulvia/cms.agents", "ulvia/sandbox", "ulvia/llm"]);
/** Optional execution adapters require an explicit native fixture. Absence earns no measurement or coverage credit. */
export function executionScenarios(inventory: CapabilityInventory, fixture: string) {
    return inventory.targets
        .filter((target) => !target.retained && contracts.has(target.release.contractId))
        .flatMap((target) =>
            target.definition.bindings.flatMap((binding) =>
                requiredVariants(target).map((variant) => {
                    const obligation = { target: target.key, binding: binding.id, variant };
                    const definition: ScenarioDefinition = {
                        id: `execution.${target.release.contractId.replaceAll("/", ".")}.${target.definition.id}.${binding.id}.${variant}`,
                        version: 1,
                        fixture,
                        obligations: [obligation],
                        budget: budgetFor(target, variant),
                        samples: variant === "cold" ? 3 : 10,
                        ...loadPolicy(variant),
                    };
                    return {
                        definition,
                        async execute(environment: QueryEnvironment) {
                            if (!environment.execution) {
                                return {
                                    scenario: definition.id,
                                    status: "blocked" as const,
                                    failure:
                                        "An admitted native execution fixture with isolated compute, explicit allocation and model metering is required.",
                                    measurements: [],
                                };
                            }
                            const execution = environment.execution;
                            return sampleScenario(environment.stack, definition, obligation, (index) =>
                                execution.prepare(target, obligation, index),
                            );
                        },
                    };
                }),
            ),
        );
}
