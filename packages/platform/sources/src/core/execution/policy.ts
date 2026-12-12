import type { SourceRequirement, SourceRelease } from "ulvia-sources/interfaces/SourceRelease";
import { DEFAULT_PROVIDER_MANIFEST_LIMITS } from "ulvia-sources/execution/manifests/core/protocol/limits";
import { parseRequirements } from "ulvia-sources/execution/manifests/core/parsing/parseRequirements";
import { parseDelegation } from "ulvia-sources/execution/manifests/core/delegation/parseDelegation";

/** Shared bounded policy parsers; no separate manifest is constructed or admitted. */
export function normalizeSourceRequirements(requirements: readonly SourceRequirement[]): readonly SourceRequirement[] {
    return parseRequirements(
        requirements.map(({ sourceId: contractId, ...entry }) => ({ ...entry, contractId })),
        "$.requires",
        DEFAULT_PROVIDER_MANIFEST_LIMITS.maxRequirementsPerImplementation,
    ).map(({ contractId: sourceId, ...entry }) => Object.freeze({ ...entry, sourceId }));
}

export function normalizeSourceDelegation(value: SourceRelease["delegation"]): SourceRelease["delegation"] {
    return value === undefined ? undefined : parseDelegation(value, "$.delegation");
}
