import { compileSources, createSourceInventoryArtifact } from "@bernouy/ulvia-sdk/build";
import type { UlviaProviderFeatureServices } from "../../../ports/index";
import { officialSourceBindings, officialSourceTemplates } from "./definitions";

let pending: ReturnType<typeof compileSources<UlviaProviderFeatureServices>> | undefined;

export function compileOfficialSourceInventory() {
    return (pending ??= compileSources(officialSourceBindings, officialSourceTemplates));
}
export async function compileOfficialSourceArtifact() {
    return createSourceInventoryArtifact(await compileOfficialSourceInventory());
}

/** Official publication uses native descriptions, independently of the temporary host manifest. */
export async function compileOfficialSources() {
    return (await compileOfficialSourceInventory()).sources;
}
