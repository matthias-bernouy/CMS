export type {
    SourceRelease,
    SourceConnection,
    SourceReference,
    SourceRequirement,
    SourceDelegationPolicy,
    SourceDelegationSelector,
} from "ulvia-sources/interfaces/SourceRelease";
export type { AdmittedSourceRelease, SourceReleaseReader } from "ulvia-sources/interfaces/SourceAdmission";
export { admitSourceRelease, inspectSourceRelease } from "ulvia-sources/core/admission/index";
export { sourceHostname, assertSourceHostname, assertSourceOrigin } from "ulvia-sources/core/hostname";
export {
    admitSourceReleaseJson,
    verifyStoredSourceReleaseJson,
    verifySourceReleaseGraphJson,
} from "ulvia-sources/core/json";
export { compareSourceReleases } from "ulvia-sources/core/compatibility";
export { resolveSource } from "ulvia-sources/core/execution/resolve";
export type { ResolvedSource } from "ulvia-sources/interfaces/ResolvedSource";
export { assertSourceAdmission as assertAdmittedSource } from "ulvia-sources/core/admission/registry";
export { sourceMetadata } from "ulvia-sources/core/admission/registry";

export { SOURCE_FIXTURE_LIMITS } from "ulvia-sources/core/admission/assets";
