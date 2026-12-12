import type { SourceRequirement, SourceRelease } from "ulvia-sources/interfaces/SourceRelease";
import { DEFAULT_PROVIDER_MANIFEST_LIMITS } from "ulvia-sources/execution/manifests/core/protocol/limits";
import { parseRequirements } from "ulvia-sources/execution/manifests/core/parsing/parseRequirements";
import { parseDelegation } from "ulvia-sources/execution/manifests/core/delegation/parseDelegation";
import { requirement } from "../admission/fields";
import type { ProviderDelegationPolicy } from "ulvia-sources/execution/manifests/interfaces/ProviderManifest";

/** Shared bounded policy parsers; no separate manifest is constructed or admitted. */
export function normalizeSourceRequirements(requirements: readonly SourceRequirement[]): readonly SourceRequirement[] {
    if (
        !Array.isArray(requirements) ||
        requirements.length > DEFAULT_PROVIDER_MANIFEST_LIMITS.maxRequirementsPerImplementation
    ) {
        throw new TypeError("Source requirements exceed their count bound");
    }
    return parseRequirements(
        requirements.map(requirement).map(({ sourceId: contractId, ...entry }) => ({ ...entry, contractId })),
        "$.requires",
        DEFAULT_PROVIDER_MANIFEST_LIMITS.maxRequirementsPerImplementation,
    ).map(({ contractId: sourceId, ...entry }) => Object.freeze({ ...entry, sourceId }));
}

export function normalizeSourceDelegation(value: SourceRelease["delegation"]): SourceRelease["delegation"] {
    if (value === undefined) {
        return undefined;
    }
    if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        Object.keys(value).some((key) => !["sources", "allow"].includes(key)) ||
        !Array.isArray(value.allow) ||
        value.allow.length > 128
    ) {
        throw new TypeError("Invalid native Source delegation policy");
    }
    const allow = value.allow.map((selector) => {
        if (
            !selector ||
            typeof selector !== "object" ||
            Array.isArray(selector) ||
            Object.keys(selector).some((key) => !["sourceId", "capabilityId", "effect", "sensitive"].includes(key))
        ) {
            throw new TypeError("Invalid native Source delegation selector");
        }
        const { sourceId: contractId, ...entry } = selector;
        return { ...entry, contractId };
    });
    const parsed = parseDelegation({ sources: value.sources, allow }, "$.delegation");
    return {
        sources: parsed.sources,
        allow: parsed.allow.map(({ contractId: sourceId, ...entry }) => ({ ...entry, sourceId })),
    };
}

/** Private engine boundary only; preserve captured policy order in code-owned claims. */
export function sourceDelegationToExecution(value: SourceRelease["delegation"]): ProviderDelegationPolicy | undefined {
    normalizeSourceDelegation(value);
    return value === undefined
        ? undefined
        : {
              sources: [...value.sources],
              allow: value.allow.map(({ sourceId: contractId, ...entry }) => ({ ...entry, contractId })),
          };
}

/** Explicit build/migration boundary, never a native JSON parser alias. */
export function sourceDelegationFromExecution(
    value: ProviderDelegationPolicy | undefined,
): SourceRelease["delegation"] {
    if (value === undefined) {
        return undefined;
    }
    parseDelegation(value, "$.delegation");
    return {
        sources: [...value.sources],
        allow: value.allow.map(({ contractId: sourceId, ...entry }) => ({ ...entry, sourceId })),
    };
}
