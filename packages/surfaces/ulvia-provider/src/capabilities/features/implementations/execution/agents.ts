import { agentOperatorFeature } from "@bernouy/agents/diagnostics/operator";
import { implementFeature } from "@bernouy/ulvia-sdk";
import { retainedCmsAgentsFeature } from "@bernouy/agents/retained";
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
    delegation: {
        sources: ["runs.create"],
        allow: [
            { contractId: "*", capabilityId: "*", effect: "*" as const, sensitive: false },
            { contractId: "ulvia/cms.content", capabilityId: "*", effect: "*" as const, sensitive: true },
            ...[
                "get-connection",
                "list-namespaces",
                "claim-namespace",
                "get-collection-sources",
                "prepare-collection",
                "list-preparations",
                "discard-preparation",
                "capture-prepared-example",
                "publish-collection-operation",
                "get-publication-operation",
            ].map((capabilityId) => ({
                contractId: "ulvia/cms.authoring",
                capabilityId,
                effect: "*" as const,
                sensitive: true,
            })),
            ...[
                "list-collection-installations",
                "install-collection",
                "get-operation",
                "plan-collection-upgrade",
                "apply-collection-upgrade",
            ].map((capabilityId) => ({
                contractId: "ulvia/cms.installations",
                capabilityId,
                effect: "*" as const,
                sensitive: true,
            })),
        ],
    },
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
export const retainedAgentsImplementation = implementFeature<
    typeof retainedCmsAgentsFeature,
    UlviaProviderFeatureServices
>(retainedCmsAgentsFeature, {
    ...options,
    requires: options.requires.filter((requirement) => !requirement.capabilityId.startsWith("workspaces.")),
});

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
