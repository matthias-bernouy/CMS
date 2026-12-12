export {
    compareContractReleases,
    type CompatibilityIssue,
    type CompatibilityIssueCode,
    type ContractCompatibilityReport,
} from "ulvia-sources/language/core/compatibility/compareContractReleases";
export {
    compareSemVer,
    semVerMajor,
    type VersionBump,
    versionBump,
    releaseChannel,
    isSemVerPrerelease,
    semVerReleaseTarget,
    type ReleaseChannel,
} from "ulvia-sources/language/core/compatibility/semver";
export {
    compareVersionRanges,
    isVersionRangeSubset,
    parseVersionRange,
    satisfiesVersionRange,
    type VersionRangeChange,
} from "ulvia-sources/language/core/compatibility/versionRange";
export { isCanonicalSemVer, isRepositoryIdentifier } from "ulvia-sources/language/core/parsing/identifiers";
export { firstSchemaSubsetViolation } from "ulvia-sources/language/core/compatibility/schemaAcceptance";

export { firstProjectedOutputViolation } from "ulvia-sources/language/core/compatibility/schema/projectedOutput";
