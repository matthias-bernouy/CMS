import type { Db } from "mongodb";
import { MongoServerError } from "mongodb";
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

const HEADER = { _id: 1, instanceId: 1, siteId: 1, revision: 1, bytes: 1, stateDigest: 1 } as const;
const BODY = { ...HEADER, canonicalJson: 1 } as const;

class MongoSourceSelectionRecords implements SourceSelectionRecords {
    private readonly rows;
    constructor(db: Db) {
        this.rows = db.collection<SourceSelectionDocument>("cms_source_selections", {
            readPreference: "primary",
            readConcern: { level: "majority" },
            writeConcern: { w: "majority", j: true },
        });
    }
    async current(scope: SourceScope) {
        const row = await this.rows.findOne(
            { instanceId: scope.instanceId, siteId: scope.siteId, _id: selectionScopeKey(scope) },
            { projection: HEADER },
        );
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
        const filter = { instanceId: scope.instanceId, siteId: scope.siteId, _id: selectionScopeKey(scope) };
        for (let attempt = 0; attempt < 3; attempt++) {
            const header = await this.rows.findOne(filter, { projection: HEADER });
            if (!header) {
                return null;
            }
            validateSourceSelectionHeader(scope, header);
            const row = await this.rows.findOne(
                {
                    ...filter,
                    revision: header.revision,
                    bytes: header.bytes,
                    stateDigest: header.stateDigest,
                    $expr: { $eq: [{ $strLenBytes: "$canonicalJson" }, "$bytes"] },
                },
                { projection: BODY },
            );
            if (row) {
                return readSourceSelectionDocument(scope, row);
            }
        }
        throw new Error("SOURCE_SELECTION_CHANGED_OR_CORRUPT");
    }
    async replace(value: StoredSourceSelections, expectedRevision: number) {
        const row = sourceSelectionDocument(value);
        if (row.revision !== expectedRevision + 1) {
            return false;
        }
        if (expectedRevision === 0) {
            try {
                await this.rows.insertOne(row);
                return true;
            } catch (error) {
                if (error instanceof MongoServerError && error.code === 11000) {
                    return false;
                }
                throw error;
            }
        }
        const result = await this.rows.replaceOne(
            { _id: row._id, instanceId: row.instanceId, siteId: row.siteId, revision: expectedRevision },
            row,
        );
        return result.matchedCount === 1;
    }
}

export class MongoSourceSelectionStore extends SourceSelections {
    constructor(db: Db, scope: SourceScope, dependencies: SourceSelectionDependencies, clock: () => string) {
        super(scope, new MongoSourceSelectionRecords(db), dependencies, clock);
    }
}
