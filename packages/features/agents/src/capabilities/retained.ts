import { defineFeature } from "@bernouy/ulvia-sdk";
import type { FeatureDefinition } from "@bernouy/ulvia-sdk";
import { agentsFeature, conversationCapabilities } from "./feature";
import { legacyRun, legacyConversation } from "../schemas/public";
/** Exact old contract execution for explicitly retained installations; never selected by fresh provisioning. */
type Capability = (typeof conversationCapabilities)[number];
type RetainedCapability = Omit<Capability, "output"> & {
    output: Capability["output"] | typeof legacyRun | typeof legacyConversation;
};
export const retainedCmsAgentsFeature: FeatureDefinition<readonly RetainedCapability[]> = defineFeature({
    ...agentsFeature,
    contractId: "ulvia/cms.agents",
    version: "1.1.1",
    capabilities: conversationCapabilities.map((capability) => ({
        ...capability,
        output:
            capability.id === "runs.create"
                ? legacyRun
                : ["conversations.create", "conversations.get"].includes(capability.id)
                  ? legacyConversation
                  : capability.output,
    })),
    documents: new URL("../../retained-docs/", import.meta.url),
});
