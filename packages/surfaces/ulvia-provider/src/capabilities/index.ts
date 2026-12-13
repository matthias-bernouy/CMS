import { createProviderOperationAdapter } from "./features/services/operations";
import { prepareOfficialSourceServices } from "./features/services/official";
import type { ProviderCapabilityRegistry } from "../dispatch/registry";
import type { UlviaProviderDependencies, UlviaProviderGateway, UlviaProviderManagement } from "../ports/index";
import { registerOfficialFeatures } from "./features";
import type { CollectionSources } from "./installations/sources/index";
import type { ProviderOperationExecutor } from "../operations/ProviderOperationExecutor";

export async function registerOfficialProviderCapabilities(
    dispatcher: ProviderCapabilityRegistry,
    dependencies: UlviaProviderDependencies,
    gateway: UlviaProviderGateway | undefined,
    operations?: ProviderOperationExecutor,
    providerManagement?: UlviaProviderManagement,
    collectionSources?: CollectionSources,
    enabledContracts?: readonly ImplementationRelease[],
    featureOptions?: ProviderRegistrationOptions,
): Promise<void> {
    if (enabledContracts) {
        await registerOfficialFeatures(
            dispatcher,
            prepareOfficialSourceServices(dependencies, gateway, operations, providerManagement, collectionSources),
            enabledContracts,
            featureOptions
                ? {
                      ...featureOptions,
                      operations:
                          featureOptions.operations ??
                          (operations ? createProviderOperationAdapter(operations) : undefined),
                  }
                : featureOptions,
        );
    }
}

export { loadOfficialFeatures } from "./features";

export { registerOfficialFeatures };
export type { UlviaProviderFeatureServices } from "../ports/index";
export { CollectionSources } from "./installations/sources/index";
export type {
    CmsFileWorkspace,
    UlviaProviderDependencies,
    UlviaProviderGateway,
    UlviaProviderManagement,
} from "../ports/index";

import type { ImplementationRelease, ProviderRegistrationOptions } from "@bernouy/ulvia-sdk/runtime";
