import { createHash } from "node:crypto";
import { ReadConcern } from "mongodb";
import type { Db } from "mongodb";
import { SchemaResolutionError } from "@bernouy/ulvia-sources/language/resolution";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SchemaVersionStore, SchemaVersionScope, SchemaVersionMetadata } from "./interfaces";

/** One atomic immutable record; safe across hosts without multi-document transactions. */
export class MongoSchemaVersions implements SchemaVersionStore {
    readonly #db: Db;
    constructor(db: Db) {
        this.#db = db.client.db(db.databaseName, {
            writeConcern: { w: "majority", j: true },
            readConcern: new ReadConcern("majority"),
        });
    }
    async seal(scope: SchemaVersionScope, descriptor: SchemaVersionMetadata): Promise<void> {
        if (
            [
                scope.siteId,
                scope.providerId,
                scope.installationId,
                scope.instanceId,
                scope.contractId,
                scope.resolverId,
            ].some((value) => !value || typeof value !== "string") ||
            typeof descriptor.resourceId !== "string" ||
            !descriptor.resourceId ||
            typeof descriptor.version !== "string" ||
            !descriptor.version ||
            !/^sha256:[a-f0-9]{64}$/u.test(descriptor.digest)
        ) {
            throw new TypeError("Missing schema version scope");
        }
        const digest = descriptor.digest;
        const identity = { ...scope, resourceId: descriptor.resourceId, version: descriptor.version };
        const _id = createHash("sha256").update(canonicalizeIJson(identity)).digest("hex");
        const collection = this.#db.collection<{ _id: string; digest: string }>("schema_versions");
        try {
            await collection.insertOne({ _id, digest });
        } catch (error) {
            if ((error as { code?: number }).code !== 11000) {
                throw error;
            }
            const previous = await collection.findOne(
                {
                    _id,
                    digest,
                    $expr: { $eq: [{ $type: "$digest" }, "string"] },
                },
                { maxTimeMS: 2000, projection: { _id: 0, digest: 1 } },
            );
            if (previous?.digest !== digest) {
                throw new SchemaResolutionError("SCHEMA_VERSION_CONFLICT");
            }
        }
    }
}
