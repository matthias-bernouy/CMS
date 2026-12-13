import type {
    SourceScope,
    SourceSelection,
    SourceCapabilityGrants,
    SourceSelectionContext,
    SourceSelectionPlan,
    SourceSelectionReader,
    StoredSourceSelections,
    SourceSelectionInstallationPin,
} from "@bernouy/ulvia-sources/runtime";

export interface SourceSelectionSnapshot {
    readonly context: SourceSelectionContext;
    readonly installations: readonly SourceSelectionInstallationPin[];
}

export interface SourceSelectionDependencies {
    capture(selections: readonly SourceSelection[], grants: SourceCapabilityGrants): Promise<SourceSelectionSnapshot>;
    isCurrent(
        selections: readonly SourceSelection[],
        pins: readonly SourceSelectionInstallationPin[],
    ): Promise<boolean>;
}

/** Host authorization and maintenance fencing remain mandatory at the command boundary. */
export interface SourceSelectionStore extends SourceSelectionReader {
    readonly scope: SourceScope;
    replace(
        scope: SourceScope,
        selections: unknown,
        expectedRevision: number,
        grants: SourceCapabilityGrants,
        beforeCommit?: () => Promise<void>,
    ): Promise<{
        state: StoredSourceSelections;
        plan: SourceSelectionPlan;
    }>;
}

export interface SourceSelectionRecords extends SourceSelectionReader {
    replace(value: StoredSourceSelections, expectedRevision: number): Promise<boolean>;
}

export interface SourceSelectionDocument extends SourceScope {
    readonly _id: string;
    readonly revision: number;
    readonly bytes: number;
    readonly stateDigest: string;
    readonly canonicalJson: string;
}
