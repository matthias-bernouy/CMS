import type { SourceScope, StoredSourceSelections } from "@bernouy/ulvia-sources/runtime";
import type {
    SourceSelectionRecords,
    SourceSelectionDependencies,
    SourceSelectionDocument,
} from "../../interfaces/selections";
import { SourceSelections } from "../../core/selections/SourceSelections";
import {
    selectionScopeKey,
    sourceSelectionDocument,
    readSourceSelectionDocument,
    validateSourceSelectionHeader,
} from "../../core/selections/state";

export class InMemorySourceSelectionRecords implements SourceSelectionRecords {
    private readonly rows = new Map<string, SourceSelectionDocument>();
    async current(scope: SourceScope) {
        const row = this.rows.get(selectionScopeKey(scope));
        if (!row) {
            return null;
        }
        validateSourceSelectionHeader(scope, row);
        return Object.freeze({
            instanceId: row.instanceId,
            siteId: row.siteId,
            revision: row.revision,
            stateDigest: row.stateDigest,
        });
    }
    async get(scope: SourceScope) {
        const row = this.rows.get(selectionScopeKey(scope));
        return row ? readSourceSelectionDocument(scope, row) : null;
    }
    async replace(value: StoredSourceSelections, expectedRevision: number) {
        const row = sourceSelectionDocument(value);
        const previous = this.rows.get(row._id);
        if (row.revision !== expectedRevision + 1 || (previous?.revision ?? 0) !== expectedRevision) {
            return false;
        }
        this.rows.set(row._id, row);
        return true;
    }
}

export class InMemorySourceSelectionStore extends SourceSelections {
    constructor(
        scope: SourceScope,
        dependencies: SourceSelectionDependencies,
        clock: () => string,
        records = new InMemorySourceSelectionRecords(),
    ) {
        super(scope, records, dependencies, clock);
    }
}
