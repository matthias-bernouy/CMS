import { admitProviderManifest } from "@bernouy/ulvia-sources/execution";
import type { ContractReleaseReader } from "@bernouy/ulvia-sources/language/catalogue";
import definition from "./definition.json";
import { compileOfficialFeatures } from "../../capabilities/features/compatibility/compile";

export { compileOfficialFeatures };
export { compileRetainedFeatures, readRetainedContracts } from "../../capabilities/features/compatibility/compile";
export { readHistoricalContracts } from "../../capabilities/features/compatibility/archive";
export { prepareOfficialRetirements } from "../../capabilities/features/compatibility/retirement";

/** All exact implementation claims and dependencies come from the selected SDK inventory. */
export async function compileOfficialManifest(
    catalogue: ContractReleaseReader,
    features: Awaited<ReturnType<typeof compileOfficialFeatures>>,
) {
    return admitProviderManifest({ ...definition, implementations: features.implementations }, catalogue);
}

export { compileOfficialSources } from "../../capabilities/features/sources/build";
export {
    compileOfficialSourceInventory,
    compileOfficialSourceArtifact,
} from "../../capabilities/features/sources/build";
