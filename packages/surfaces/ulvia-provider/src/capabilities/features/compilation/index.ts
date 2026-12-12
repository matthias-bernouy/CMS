import { verifyStoredContractReleaseJson } from "@bernouy/ulvia-sources/language";
import type { CompiledImplementations } from "@bernouy/ulvia-sdk";
import { supportedRetained as retained } from "../compatibility/supported";
import { compileImplementations } from "@bernouy/ulvia-sdk/build";
import type { UlviaProviderFeatureServices } from "../../../ports/index";
import { officialFeatureImplementations, officialFeatureTemplates } from "../inventory";

let compilation: ReturnType<typeof compileImplementations<UlviaProviderFeatureServices>> | undefined;

/** Build-only compilation emits release claims and the serializable runtime artifact. */
export function compileOfficialFeatures() {
    return (compilation ??= compileImplementations(officialFeatureImplementations, officialFeatureTemplates));
}

/** The first Source epoch has no earlier Source runtime claims; old APIs are migration-only. */
export async function compileRetainedFeatures(): Promise<
    readonly CompiledImplementations<UlviaProviderFeatureServices>[]
> {
    return [];
}

/** Exact predecessor metadata never grants an executable claim. */
export function readRetainedContracts() {
    return Promise.all(
        retained.map(({ canonicalJson, digest }) => verifyStoredContractReleaseJson(canonicalJson, digest)),
    );
}
