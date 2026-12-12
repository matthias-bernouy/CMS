import { budgetFor, requiredVariants, loadPolicy } from "../../../../capabilities/policies";
import { freshTenants } from "../../../installations/fresh";
import { exampleResources } from "../resource/publish";
import { runExampleRead } from "../plan";
import { prepareDocumentRead } from "./recipe";
import type { CapabilityInventory } from "../../../../capabilities/types";
import type { QueryEnvironment } from "../../../queries/execute";

export function documentReadScenarios(inventory: CapabilityInventory, fixture: string) {
    const resources = exampleResources(inventory, undefined, true);
    const fresh = freshTenants(inventory);
    return inventory.targets
        .filter(
            (target) =>
                !target.retained &&
                target.release.contractId === "ulvia/cms.content" &&
                ["presentations.get", "blocs.catalogue"].includes(target.definition.id),
        )
        .flatMap((target) =>
            target.definition.bindings.flatMap(({ id: binding }) =>
                requiredVariants(target).map((variant) => {
                    const definition = {
                        id: `collection-documents.${target.definition.id}.${binding}.${variant}`,
                        version: 1,
                        fixture,
                        samples: variant === "cold" ? 3 : 10,
                        obligations: [{ target: target.key, binding, variant }],
                        budget: budgetFor(target, variant),
                        ...loadPolicy(variant),
                    };
                    return {
                        definition,
                        execute: (environment: QueryEnvironment) =>
                            runExampleRead(
                                inventory,
                                environment,
                                definition,
                                target.definition.id,
                                binding,
                                variant === "history"
                                    ? "history"
                                    : variant === "invalidation"
                                      ? "invalidation"
                                      : "large",
                                fresh,
                                resources,
                                async (...args) => {
                                    const sample = await prepareDocumentRead(...args);
                                    return variant === "cold"
                                        ? {
                                              ...sample,
                                              beforeMeasure: async () => {
                                                  await environment.stack.restartProvider();
                                                  await sample.beforeMeasure?.();
                                              },
                                          }
                                        : sample;
                                },
                            ),
                    };
                }),
            ),
        );
}
