import { assembleSourceReleases } from "@bernouy/ulvia-sources/assembly";
import { parseProviderManifest } from "@bernouy/ulvia-sources/execution";
import definition from "../../../exports/provider/definition.json";
import { compileOfficialFeatures } from "./index";

/** Single published source releases; the old execution engines consume private projections. */
export async function compileOfficialSources() {
    const features = await compileOfficialFeatures();
    return assembleSourceReleases(
        parseProviderManifest({ ...definition, implementations: features.implementations }),
        features.contracts,
    );
}
