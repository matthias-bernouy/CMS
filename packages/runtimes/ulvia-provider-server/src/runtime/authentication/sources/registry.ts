import type { Db } from "mongodb";
import { serializeProviderInstance } from "../../instances/MongoProviderInstanceRegistry";
import type { ProviderInstanceDocument } from "../../instances/MongoProviderInstanceRegistry";
import type { ProviderInstanceRecord } from "@bernouy/ulvia-provider";
import { instanceDatabaseName } from "../../stores/storageRoots";

export type SourceInstanceState = Pick<ProviderInstanceRecord, "id" | "status" | "revision" | "storageKey">;

const metadata = Object.fromEntries(
    [
        "id",
        "idempotencyKey",
        "idempotencyFingerprint",
        "creationAuthority",
        "storageKey",
        "cmsUrl",
        "gatewayUrl",
        "label",
        "status",
        "systemPlan",
        "repository",
        "failure",
        "revision",
        "createdAt",
        "updatedAt",
    ].map((key) => [key, `$${key}`]),
);
const valid = { $lte: [{ $bsonSize: metadata }, 1024 * 1024] };
const projection = { _id: 0, valid, document: { $cond: [valid, metadata, "$$REMOVE"] } };
type Row = { valid: boolean; document?: ProviderInstanceDocument };

/** Projects at most 1 MiB per registry row, excluding unrelated fields before transfer. */
export class MongoSourceInstanceReader {
    readonly #rows;
    constructor(db: Db) {
        this.#rows = db.collection("ulvia_provider_instances", {
            readPreference: "primary",
            readConcern: { level: "majority" },
        });
    }
    /** Live realm fencing does not hydrate the system plan or creation/domain metadata. */
    async current(id: string): Promise<SourceInstanceState | null> {
        const fields = { id: "$id", status: "$status", revision: "$revision", storageKey: "$storageKey" };
        const bounded = { $lte: [{ $bsonSize: fields }, 4096] };
        const cursor = this.#rows.aggregate<{ valid: boolean; document?: SourceInstanceState }>(
            [
                { $match: { id } },
                { $limit: 1 },
                { $project: { _id: 0, valid: bounded, document: { $cond: [bounded, fields, "$$REMOVE"] } } },
            ],
            { maxTimeMS: 2000 },
        );
        try {
            const row = await cursor.next();
            if (!row) {
                return null;
            }
            const state = row.document;
            if (
                !row.valid ||
                !state ||
                state.id !== id ||
                !Number.isSafeInteger(state.revision) ||
                state.revision < 1 ||
                typeof state.status !== "string" ||
                state.status.length > 32 ||
                typeof state.storageKey !== "string"
            ) {
                throw new Error("SOURCE_INSTANCE_METADATA_BOUND");
            }
            try {
                instanceDatabaseName(state.storageKey);
            } catch {
                throw new Error("SOURCE_INSTANCE_METADATA_BOUND");
            }
            return state;
        } finally {
            await cursor.close();
        }
    }
    async *scan() {
        const cursor = this.#rows.aggregate<Row>([{ $sort: { id: 1 } }, { $project: projection }], {
            batchSize: 50,
            maxTimeMS: 5000,
        });
        try {
            for await (const row of cursor) {
                yield decode(row);
            }
        } finally {
            await cursor.close();
        }
    }
    async get(id: string) {
        const cursor = this.#rows.aggregate<Row>([{ $match: { id } }, { $limit: 1 }, { $project: projection }], {
            maxTimeMS: 2000,
        });
        try {
            const row = await cursor.next();
            return row ? decode(row) : null;
        } finally {
            await cursor.close();
        }
    }
}
function decode(row: Row) {
    if (row.valid !== true || !row.document) {
        throw new Error("SOURCE_INSTANCE_METADATA_BOUND");
    }
    return serializeProviderInstance(row.document);
}
