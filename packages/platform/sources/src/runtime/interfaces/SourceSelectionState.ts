import type { SourceScope, SourceSelection, SourceInstallationReference } from "./SourceState";
import type { SourceCapabilityGrants } from "./SourceSelectionPlan";

export interface SourceSelectionInstallationPin {
    readonly reference: SourceInstallationReference;
    readonly authorityDigest: string;
}

/** Persisted intent and review evidence. Dispatch must independently fence current authority. */
export interface StoredSourceSelections extends SourceScope {
    readonly format: "ulvia-source-selections/v1";
    readonly revision: number;
    readonly selections: readonly SourceSelection[];
    readonly grants: SourceCapabilityGrants;
    readonly review: Readonly<{
        planDigest: string;
        installations: readonly SourceSelectionInstallationPin[];
    }>;
    readonly updatedAt: string;
}

export interface SourceSelectionReader {
    get(scope: SourceScope): Promise<StoredSourceSelections | null>;
    current(scope: SourceScope): Promise<SourceSelectionStateHead | null>;
}
export interface SourceSelectionStateHead extends SourceScope {
    readonly revision: number;
    readonly stateDigest: string;
}
