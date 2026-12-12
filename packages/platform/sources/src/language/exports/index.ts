export type { ContractEventDefinition } from "ulvia-sources/language/interfaces/ContractEvent";
export { isJsonEventSchema } from "ulvia-sources/language/core/events/schema";
export {
    computeReleaseDigest,
    isReleaseDigest,
    type ReleaseDigest,
} from "ulvia-sources/language/core/admission/digest";
export { ReleaseValidationError, type ReleaseValidationCode } from "ulvia-sources/language/core/protocol/errors";
export { DEFAULT_RELEASE_LIMITS, type ReleaseLimits } from "ulvia-sources/language/core/protocol/limits";
export { canonicalReleaseBytes, canonicalizeRelease } from "ulvia-sources/language/core/admission/release";
export {
    admitContractRelease,
    admitContractReleaseJson,
    verifyStoredContractReleaseJson,
    type AdmittedContractRelease,
    type VerifiedFixtureAsset,
} from "ulvia-sources/language/core/admission/admitContractRelease";
export {
    admitContractBundle,
    admitContractBundleJson,
    type ContractBundleAsset,
} from "ulvia-sources/language/core/admission/admitContractBundle";
export type {
    CapabilityAccess,
    CapabilityBehavior,
    CapabilityDefinition,
    CapabilityErrorDefinition,
    CapabilityExecution,
    CapabilityResponseEffect,
    CapabilityMockDefinition,
    CapabilityMockOutcome,
    CapabilityDeprecation,
    ContractFixtureAssetDefinition,
    ContractDocumentationDefinition,
    ContractParentReference,
    ContractRelease,
    CapabilityApi,
} from "ulvia-sources/language/interfaces/ContractRelease";
export {
    parseContractRelease,
    parseContractReleaseJson,
} from "ulvia-sources/language/core/parsing/releases/contract";
export {
    resolveContract,
    effectiveLineageCapabilities,
    effectiveLineageEvents,
    findImplementedContract,
    resolveContractLineage,
} from "ulvia-sources/language/core/compatibility/lineage/resolveLineage";

export type { CapabilityBinding } from "ulvia-sources/language/interfaces/CapabilityBinding";

export type {
    ResolvedContract,
    ResolvedCapability,
    ResolvedEvent,
} from "ulvia-sources/language/interfaces/ResolvedContract";

export type { SchemaDescriptor, SchemaField } from "ulvia-sources/language/interfaces/UlviaSchema";
export {
    RESOLVED_SCHEMA_LIMITS,
    schemaResolverInputSchema,
    schemaDescriptorOutputSchema,
    schemaChoicesInputSchema,
    schemaChoicesOutputSchema,
} from "ulvia-sources/language/core/language/resolution/protocol";
