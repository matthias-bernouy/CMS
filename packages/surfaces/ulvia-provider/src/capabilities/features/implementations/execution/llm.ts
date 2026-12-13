import { implementFeature } from "@bernouy/ulvia-sdk";
import { llmFeature } from "@bernouy/llm/feature";
import type { UlviaProviderFeatureServices } from "../../../../ports/index";
export const llmImplementation = implementFeature(llmFeature, {
    services: (dependencies: UlviaProviderFeatureServices) => {
        if (!dependencies.llmServices) {
            throw new TypeError("Llm requires injected services");
        }
        return dependencies.llmServices;
    },
});
