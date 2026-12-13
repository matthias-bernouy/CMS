import { implementFeature } from "@bernouy/ulvia-sdk";
import { sandboxFeature } from "@bernouy/sandbox-service/feature";
import type { UlviaProviderFeatureServices } from "../../../../ports/index";
export const sandboxImplementation = implementFeature(sandboxFeature, {
    services: (dependencies: UlviaProviderFeatureServices) => {
        if (!dependencies.sandboxServices) {
            throw new TypeError("Sandbox requires injected services");
        }
        return dependencies.sandboxServices;
    },
});
