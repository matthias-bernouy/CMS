import type { FeatureDefinition, SourceDefinition, SourceImplementation } from "@bernouy/ulvia-sdk";
import type { SourceRequirement } from "@bernouy/ulvia-sources";
import { z } from "@bernouy/ulvia-sdk";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import {
    normalizeSourceRequirements,
    normalizeSourceDelegation,
    sourceDelegationFromExecution,
    sourceDelegationToExecution,
} from "@bernouy/ulvia-sources/execution";
import { officialFeatureImplementations, officialFeatureTemplates } from "../inventory";
import type { UlviaProviderFeatureServices } from "../../../ports/index";
import host from "../../../exports/provider/definition.json";

// The temporary host description is code-owned configuration, never an admitted manifest input here.
if (canonicalizeIJson(host.configuration) !== canonicalizeIJson({ type: "object", properties: {}, required: [] })) {
    throw new TypeError("Official Source configuration requires an explicit authored schema change");
}
const connection = Object.freeze({
    buildVersionRange: host.buildVersionRange,
    configuration: z.strictObject({}),
    credentialSlots: Object.freeze(
        host.credentialSlots.map((slot) => {
            const secretType = slot.secretType;
            if (secretType !== "password" && secretType !== "private-key" && secretType !== "token") {
                throw new TypeError("Invalid official Source credential slot");
            }
            return Object.freeze({ ...slot, secretType });
        }),
    ),
    endpoint: Object.freeze({ ...host.endpoint, allowedOrigins: Object.freeze([...host.endpoint.allowedOrigins]) }),
});
const definitions = new Map<FeatureDefinition, SourceDefinition>();
const visiting = new Set<FeatureDefinition>();

function nativeDefinition(feature: FeatureDefinition): SourceDefinition {
    const existing = definitions.get(feature);
    if (existing) {
        return existing;
    }
    if (visiting.has(feature) || visiting.size >= 24) {
        throw new TypeError("Official Source definition lineage exceeds its bound or contains a cycle");
    }
    visiting.add(feature);
    const implementation = officialFeatureImplementations.find((entry) => entry.feature === feature);
    const { contractId: sourceId, extends: parent, ...metadata } = feature;
    const requirements = new Map<string, SourceRequirement>();
    if (implementation) {
        for (const { contractId, ...entry } of [...host.requires, ...(implementation.requires ?? [])]) {
            const key = `${contractId}\0${entry.capabilityId}`;
            const previous = requirements.get(key);
            if (previous && previous.versionRange !== entry.versionRange) {
                throw new TypeError("Official Source requirements have conflicting ranges");
            }
            requirements.set(key, {
                ...entry,
                sourceId: contractId,
                optional: entry.optional && (previous?.optional ?? true),
            });
        }
    }
    const delegation = normalizeSourceDelegation(sourceDelegationFromExecution(implementation?.delegation));
    const source: SourceDefinition = Object.freeze({
        ...metadata,
        sourceId,
        publishedAt: host.provenance.publishedAt,
        requires: normalizeSourceRequirements([...requirements.values()]),
        ...(implementation ? { connection } : {}),
        ...(delegation ? { delegation } : {}),
        ...(parent ? { extends: nativeDefinition(parent) } : {}),
    });
    visiting.delete(feature);
    definitions.set(feature, source);
    return source;
}

/** Preserve existing typed factories while replacing their publication model with complete native Source policy. */
export const officialSourceBindings: readonly SourceImplementation<UlviaProviderFeatureServices>[] = Object.freeze(
    officialFeatureImplementations.map((implementation) => {
        const source = nativeDefinition(implementation.feature);
        return Object.freeze({
            source,
            implementation: Object.freeze({
                ...implementation,
                requires: source.requires.map(({ sourceId: contractId, ...entry }) => ({ ...entry, contractId })),
                ...(source.delegation ? { delegation: sourceDelegationToExecution(source.delegation) } : {}),
            }),
        });
    }),
);
export const officialSourceTemplates = Object.freeze(
    officialFeatureTemplates.map((feature) => nativeDefinition(feature)),
);
