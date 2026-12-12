import type { AdmittedSourceRelease } from "ulvia-sources/interfaces/SourceAdmission";
import type { ResolvedSource } from "ulvia-sources/interfaces/ResolvedSource";
import { parseVersionRange, satisfiesVersionRange } from "ulvia-sources/language/exports/compatibility";
import { assertSourceAdmission } from "../admission/registry";
import { resolveSource } from "./resolve";

/** Description witnesses do not install dependencies or prove runtime availability. */
export async function verifySourceReferences(
    source: AdmittedSourceRelease,
    inventory: readonly AdmittedSourceRelease[],
    available: readonly AdmittedSourceRelease[] = inventory,
): Promise<void> {
    if (inventory.length > 512 || available.length > 512) {
        throw new TypeError("Source reference inventory exceeds its count bound");
    }
    const coordinates = new Map<string, AdmittedSourceRelease>();
    for (const entry of inventory) {
        assertSourceAdmission(entry);
        const key = `${entry.release.sourceId}\0${entry.release.version}`;
        if (coordinates.has(key)) {
            throw new TypeError("Duplicate Source reference coordinate");
        }
        coordinates.set(key, entry);
    }
    for (const entry of available) {
        assertSourceAdmission(entry);
        if (coordinates.get(`${entry.release.sourceId}\0${entry.release.version}`)?.digest !== entry.digest) {
            throw new TypeError("Available Source witness is absent from the verified inventory");
        }
    }
    const reader = { get: async (id: string, version: string) => coordinates.get(`${id}\0${version}`) ?? null };
    const resolved = new Map<AdmittedSourceRelease, Promise<ResolvedSource>>();
    function view(entry: AdmittedSourceRelease) {
        let result = resolved.get(entry);
        if (!result) {
            result = resolveSource(reader, entry);
            resolved.set(entry, result);
        }
        return result;
    }
    const own = await view(source);
    for (const selector of source.release.delegation?.sources ?? []) {
        if (selector !== "*" && !own.capabilities.some(({ definition }) => definition.id === selector)) {
            throw new TypeError(`Unknown Source delegation origin: ${selector}`);
        }
    }
    for (const requirement of source.release.requires) {
        const range = parseVersionRange(requirement.versionRange, "$.requires.versionRange");
        let witnessed = false;
        for (const entry of available) {
            if (
                entry.release.sourceId === requirement.sourceId &&
                satisfiesVersionRange(entry.release.version, range) &&
                (await view(entry)).capabilities.some(({ definition }) => definition.id === requirement.capabilityId)
            ) {
                witnessed = true;
                break;
            }
        }
        if (!witnessed && !requirement.optional) {
            throw new TypeError(
                `Source requirement is unavailable: ${requirement.sourceId}:${requirement.capabilityId}`,
            );
        }
    }
}
