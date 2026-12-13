import type { SystemInstallationPlan } from "@bernouy/ulvia-provider";
import type { StoredProviderInstallation } from "@bernouy/ulvia-sources/execution/installations";
import type { StoredContractSelections } from "@bernouy/ulvia-sources/execution/selections";
import type {
    SourceScope,
    SourceSelection,
    SourceCapabilityGrants,
    SourceSelectionAuthority,
} from "@bernouy/ulvia-sources/runtime";
import type { SourceInstallationCandidate } from "@bernouy/repository/sources/runtime";

/** Reviewed current metadata, after the separate known predecessor semantic upgrade. */
export interface OfficialSourceStateSnapshot {
    readonly scope: SourceScope;
    readonly plan: SystemInstallationPlan;
    readonly installation: StoredProviderInstallation;
    readonly selected: StoredContractSelections;
}
export interface OfficialSourceStateProposal extends SourceScope {
    readonly format: "ulvia-official-source-state-proposal/v1";
    readonly expectedSnapshotDigest: string;
    readonly installations: readonly Readonly<{
        candidate: SourceInstallationCandidate;
        status: "enabled";
        createdAt: string;
    }>[];
    readonly selections: readonly SourceSelection[];
    readonly grants: SourceCapabilityGrants;
    readonly authority: SourceSelectionAuthority;
    readonly retired: readonly string[];
    readonly runtimeReadiness: "not-evaluated";
}
