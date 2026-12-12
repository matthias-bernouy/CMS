import { readDocumentationSource } from "./documentation";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
    admitContractBundleJson,
    admitContractReleaseJson,
    parseContractReleaseJson,
    type AdmittedContractRelease,
} from "@bernouy/ulvia-sources/language";
import { compileCapabilitySource } from "./fragments";
export { compileCapabilitySource as compileContractSource } from "./fragments";

export async function prepareContractSource(
    directory: string,
): Promise<Readonly<{ sourceJson: string; admission: AdmittedContractRelease }>> {
    const sourceJson = await compileCapabilitySource(directory);
    const fixtureAssets = parseContractReleaseJson(sourceJson).fixtureAssets ?? [];
    const assets: { id: string; bytes: Uint8Array | Blob }[] = await Promise.all(
        fixtureAssets.map(async ({ id }) => ({ id, bytes: await readFile(join(directory, "fixtures", id)) })),
    );
    assets.push(...(await readDocumentationSource(directory)).assets);
    const admission = assets.length
        ? await admitContractBundleJson(sourceJson, assets)
        : await admitContractReleaseJson(sourceJson);
    return { sourceJson, admission };
}
