export { sourceExecutionProjection } from "ulvia-sources/core/projections";
export type { SourceExecutionProjection } from "ulvia-sources/interfaces/SourceAdmission";
export * from "ulvia-sources/execution/exports/index";
export { verifySourceReferences } from "ulvia-sources/core/execution/references";
export {
    normalizeSourceRequirements,
    normalizeSourceDelegation,
    sourceDelegationFromExecution,
    sourceDelegationToExecution,
} from "ulvia-sources/core/execution/policy";
