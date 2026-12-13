import { agentOperatorFeature } from "@bernouy/agents/diagnostics/operator";
import { implementFeature } from "@bernouy/ulvia-sdk";
import { agentsFeature } from "@bernouy/agents/feature";
import type { UlviaProviderFeatureServices } from "../../../../ports/index";
import { sandboxFeature } from "@bernouy/sandbox-service/feature";
import { llmFeature } from "@bernouy/llm/feature";
const options = {
    requires: [sandboxFeature, llmFeature].flatMap((feature) =>
        feature.capabilities.map((capability) => ({
            contractId: feature.contractId,
            capabilityId: capability.id,
            versionRange: "^1.0.0",
            optional: false,
        })),
    ),
    services: (dependencies: UlviaProviderFeatureServices) => {
        if (!dependencies.agentServices) {
            throw new TypeError("Agent requires injected services");
        }
        return dependencies.agentServices;
    },
};
export const agentsImplementation = implementFeature<typeof agentsFeature, UlviaProviderFeatureServices>(
    agentsFeature,
    {
        ...options,
        delegation: {
            sources: ["runs.create", "runs.start"],
            allow: [
                { contractId: "*", capabilityId: "*", effect: "*", sensitive: false },
                { contractId: "*", capabilityId: "*", effect: "*", sensitive: true },
            ],
        },
    },
);
export const agentOperatorImplementation = implementFeature<typeof agentOperatorFeature, UlviaProviderFeatureServices>(
    agentOperatorFeature,
    {
        services: (dependencies) => {
            if (!dependencies.agentOperator) {
                throw new TypeError("Operator diagnostics require host services");
            }
            return { agentOperator: dependencies.agentOperator };
        },
    },
);
