export type {
    CatalogueContractRelease,
    ContractReleaseDeprecation,
    ContractReleaseYank,
    ContractReleaseReader,
} from "ulvia-sources/language/interfaces/ContractReleaseReader";

export {
    resolveContract,
    effectiveLineageCapabilities,
    findImplementedContract,
    resolveContractLineage,
} from "ulvia-sources/language/core/compatibility/lineage/resolveLineage";

export type { ResolvedContract, ResolvedCapability } from "ulvia-sources/language/interfaces/ResolvedContract";

export { VerifiedArtifactCache } from "ulvia-sources/language/core/catalogue/VerifiedArtifactCache";

export { verifySpecialization } from "ulvia-sources/language/core/compatibility/lineage/verifySpecialization";
