import type { Collection, Db } from "mongodb";
import { listPublications } from "./listPublications";
import type { PublicationOperationDocument } from "./listPublications";
import type { ProviderPublicationActor } from "@bernouy/ulvia-provider";
import { latestOperation } from "./latestOperation";
import type { ProviderOperationPage, ProviderOperationRecord, ProviderOperationStore } from "@bernouy/ulvia-provider";

type OperationDocument = Omit<ProviderOperationRecord, "id"> & { _id: string };

export class MongoProviderOperationStore implements ProviderOperationStore {
    readonly #records: Collection<OperationDocument>;
    readonly #publications: Collection<PublicationOperationDocument>;

    constructor(db: Db) {
        this.#records = db.collection("ulvia_provider_operations");
        this.#publications = db.collection("ulvia_provider_operations");
    }

    async init(): Promise<void> {
        await Promise.all([
            this.#records.createIndex(
                { siteId: 1, contractId: 1, "context.contractVersion": 1, capabilityId: 1, idempotencyKey: 1 },
                { unique: true, name: "provider_operation_release_idempotency" },
            ),
            this.#records.createIndex(
                { siteId: 1, contractId: 1, capabilityId: 1, "context.providerId": 1, "context.subjectId": 1, _id: -1 },
                { name: "provider_operation_author_history" },
            ),
            this.#records.createIndex({ status: 1, "lease.expiresAt": 1 }, { name: "provider_operation_recovery" }),
            this.#records.createIndex(
                { siteId: 1, contractId: 1, capabilityId: 1, _id: -1 },
                { name: "provider_operation_capability_latest" },
            ),
            this.#records.createIndex(
                { siteId: 1, contractId: 1, _id: -1 },
                { name: "provider_operation_contract_history" },
            ),
        ]);
        try {
            await this.#records.dropIndex("provider_operation_idempotency");
        } catch (error) {
            if ((error as { code?: number }).code !== 27) {
                throw error;
            }
        }
    }

    latest(siteId: string, contractId: string, capabilityId: string) {
        return latestOperation(this.#records, siteId, contractId, capabilityId);
    }

    async createOrGet(record: ProviderOperationRecord): Promise<{ record: ProviderOperationRecord; created: boolean }> {
        const document = toDocument(record);
        try {
            await this.#records.insertOne(document);
            return { record: structuredClone(record), created: true };
        } catch (error) {
            if ((error as { code?: number }).code !== 11000) {
                throw error;
            }
            const existing = await this.#records.findOne({
                siteId: record.siteId,
                contractId: record.contractId,
                "context.contractVersion": record.context.contractVersion,
                capabilityId: record.capabilityId,
                idempotencyKey: record.idempotencyKey,
            });
            if (!existing) {
                throw error;
            }
            return { record: fromDocument(existing), created: false };
        }
    }

    async get(siteId: string, id: string): Promise<ProviderOperationRecord | null> {
        const document = await this.#records.findOne({ _id: id, siteId });
        return document ? fromDocument(document) : null;
    }

    async list(
        siteId: string,
        contractId: string,
        cursor: string | undefined,
        limit: number,
    ): Promise<ProviderOperationPage> {
        const documents = await this.#records
            .find({ siteId, contractId, ...(cursor ? { _id: { $lt: cursor } } : {}) })
            .sort({ _id: -1 })
            .limit(limit + 1)
            .toArray();
        const hasMore = documents.length > limit;
        const items = documents.slice(0, limit).map(fromDocument);
        return { items, ...(hasMore ? { nextCursor: items.at(-1)!.id } : {}) };
    }

    listPublications(siteId: string, actor: ProviderPublicationActor, cursor: string | undefined, limit: number) {
        return listPublications(this.#publications, siteId, actor, cursor, limit);
    }

    async listRecoverable(now: string, limit: number): Promise<readonly ProviderOperationRecord[]> {
        const documents = await this.#records
            .find({ $or: [{ status: "queued" }, { status: "running", "lease.expiresAt": { $lte: now } }] })
            .sort({ _id: 1 })
            .limit(limit)
            .toArray();
        return documents.map(fromDocument);
    }

    async hasPending(): Promise<boolean> {
        // Retain running leases too: their owner may have crashed before the lease expires.
        return Boolean(
            await this.#records.findOne({ status: { $in: ["queued", "running"] } }, { projection: { _id: 1 } }),
        );
    }

    async claim(id: string, revision: number, token: string, expiresAt: string, now: string): Promise<boolean> {
        const result = await this.#records.updateOne(
            {
                _id: id,
                revision,
                $or: [{ status: "queued" }, { status: "running", "lease.expiresAt": { $lte: now } }],
            },
            {
                $set: { status: "running", updatedAt: now, lease: { token, expiresAt } },
                $inc: { revision: 1 },
                $unset: { result: "", errorCode: "", errorOutput: "", errorContentLanguage: "" },
            },
        );
        return result.modifiedCount === 1;
    }

    async renew(id: string, token: string, expiresAt: string, now: string): Promise<boolean> {
        const result = await this.#records.updateOne(
            { _id: id, status: "running", "lease.token": token },
            { $set: { updatedAt: now, "lease.expiresAt": expiresAt } },
        );
        return result.matchedCount === 1;
    }

    succeed(id: string, token: string, result: unknown, now: string): Promise<boolean> {
        return this.#finish(id, token, { status: "succeeded", result: structuredClone(result) }, now);
    }

    fail(
        id: string,
        token: string,
        errorCode: string,
        now: string,
        errorOutput?: unknown,
        errorContentLanguage?: string,
    ): Promise<boolean> {
        return this.#finish(
            id,
            token,
            {
                status: "failed",
                errorCode,
                ...(errorOutput === undefined ? {} : { errorOutput: structuredClone(errorOutput) }),
                ...(errorContentLanguage ? { errorContentLanguage } : {}),
            },
            now,
        );
    }

    async #finish(
        id: string,
        token: string,
        patch: Pick<ProviderOperationRecord, "status"> &
            Partial<Pick<ProviderOperationRecord, "result" | "errorCode" | "errorOutput" | "errorContentLanguage">>,
        now: string,
    ): Promise<boolean> {
        const result = await this.#records.updateOne(
            { _id: id, status: "running", "lease.token": token },
            { $set: { ...patch, updatedAt: now }, $inc: { revision: 1 }, $unset: { lease: "" } },
        );
        return result.modifiedCount === 1;
    }
}

function toDocument(record: ProviderOperationRecord): OperationDocument {
    const { id, ...document } = structuredClone(record);
    return { _id: id, ...document };
}

function fromDocument(document: OperationDocument): ProviderOperationRecord {
    const { _id, ...record } = structuredClone(document);
    return { id: _id, ...record };
}
