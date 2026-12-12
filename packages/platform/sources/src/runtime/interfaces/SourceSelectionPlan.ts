import type { SourceReference, SourceRequirement } from "ulvia-sources/interfaces/SourceRelease";
import type { SourceReleaseReader } from "ulvia-sources/interfaces/SourceAdmission";
import type { SourceScope, SourceInstallation, SourceSelection } from "./SourceState";

export interface SourceCapabilityGrants {
    readonly default: "allow-selected";
    readonly denied: readonly Readonly<{ sourceId: string; capabilityId: string }>[];
}

export interface SourceSelectionCatalogue extends SourceReleaseReader {
    /** Current host-owned availability evidence; exact withdrawn ancestors may remain readable. */
    isSelectable(sourceId: string, version: string): Promise<boolean>;
}

export interface SourceSelectionContext {
    readonly sources: SourceSelectionCatalogue;
    readonly installations: readonly SourceInstallation[];
    readonly grants: SourceCapabilityGrants;
}

export interface SourceSelectionDependency extends SourceRequirement {
    readonly fromSource: SourceReference;
    readonly fromInstallationId: string;
    readonly present: boolean;
}

export interface SourceAuthorityCapability {
    readonly source: SourceReference;
    readonly requested: SourceReference;
    readonly owner: SourceReference;
    readonly installationId: string;
    readonly capabilityId: string;
    readonly effect: "query" | "command";
    readonly sensitive: boolean;
    readonly access: "public" | "authenticated" | "admin";
}

/** Reviewable potential authority; user/actor authorization and live scope fences remain mandatory. */
export interface SourceSelectionAuthority {
    readonly sources: readonly Readonly<{
        source: SourceReference;
        installationId: string;
        authorityId: string;
        runtimeInstanceId: string;
        accountId: string;
        endpoint: string;
    }>[];
    readonly capabilities: readonly SourceAuthorityCapability[];
    readonly machine: readonly Readonly<{ source: number; target: number }>[];
    readonly delegated: readonly Readonly<{ source: number; target: number }>[];
}

export interface SourceSelectionPlan extends SourceScope {
    readonly format: "ulvia-source-selection-plan/v1";
    readonly selections: readonly SourceSelection[];
    readonly dependencies: readonly SourceSelectionDependency[];
    readonly authority: SourceSelectionAuthority;
    readonly structurallyValid: true;
    readonly runtimeReadiness: "not-evaluated";
}
