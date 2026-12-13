import type { Db } from "mongodb";
import { serializeProviderInstance } from "../../../../runtime/instances/MongoProviderInstanceRegistry";
import type { ProviderInstanceDocument } from "../../../../runtime/instances/MongoProviderInstanceRegistry";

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
export class MongoOfficialSourceClusterRegistry {
    readonly #rows;
    constructor(db: Db) {
        this.#rows = db.collection("ulvia_provider_instances", {
            readPreference: "primary",
            readConcern: { level: "majority" },
        });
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
        throw new Error("SYSTEM_SOURCE_STATE_REGISTRY_BOUND");
    }
    return serializeProviderInstance(row.document);
}
