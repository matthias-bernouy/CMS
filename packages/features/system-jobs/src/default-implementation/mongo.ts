import { validateJob } from "../core/validation";
import type { Db, Collection, WithId } from "mongodb";
import type { FieldCrypto, EncryptedBlob } from "@bernouy/envelope-crypto";
import type { Job, JobStore } from "../interfaces/Jobs";
type Stored = Omit<Job, "inputJson" | "contextJson" | "outputJson"> & { scope: string; payload: EncryptedBlob };
export class MongoSystemJobs implements JobStore {
    private readonly collection: Collection<Stored>;
    constructor(
        db: Db,
        private readonly crypto: FieldCrypto,
        private readonly scope: string,
    ) {
        this.collection = db.collection("system_jobs");
    }
    async init() {
        await this.collection.createIndex({ scope: 1, owner: 1, id: 1 }, { unique: true });
        await this.collection.createIndex({ scope: 1, kind: 1, state: 1, createdAt: 1 });
    }
    private async pack(job: Job) {
        validateJob(job);
        const { inputJson, contextJson, outputJson, ...metadata } = job;
        return {
            ...metadata,
            scope: this.scope,
            payload: await this.crypto.encrypt(
                JSON.stringify({
                    binding: [this.scope, job.owner, job.id, job.kind],
                    inputJson,
                    contextJson,
                    outputJson,
                }),
            ),
        };
    }
    private async unpack(row: WithId<Stored> | null): Promise<Job | null> {
        if (!row) {
            return null;
        }
        const { payload, scope, _id: _ignored, ...metadata } = row;
        if (scope !== this.scope) {
            throw new Error("Job instance scope mismatch");
        }
        const content = JSON.parse(await this.crypto.decrypt(payload));
        if (JSON.stringify(content.binding) !== JSON.stringify([this.scope, row.owner, row.id, row.kind])) {
            throw new Error("Job encryption binding mismatch");
        }
        const result = {
            ...metadata,
            inputJson: content.inputJson,
            contextJson: content.contextJson,
            outputJson: content.outputJson,
        };
        validateJob(result);
        return result;
    }
    async insert(job: Job) {
        try {
            await this.collection.insertOne(await this.pack(job));
            return true;
        } catch (error) {
            if (error && typeof error === "object" && "code" in error && error.code === 11000) {
                return false;
            }
            throw error;
        }
    }
    async get(owner: string, id: string) {
        return this.unpack(await this.collection.findOne({ scope: this.scope, owner, id }, { maxTimeMS: 5000 }));
    }
    async next(kind: string) {
        return this.unpack(
            await this.collection.findOne(
                { scope: this.scope, kind, state: "queued" },
                { sort: { createdAt: 1 }, maxTimeMS: 5000 },
            ),
        );
    }
    async replace(job: Job, expectedRevision: number) {
        const packed = await this.pack(job);
        return (
            (
                await this.collection.replaceOne(
                    { scope: this.scope, owner: job.owner, id: job.id, revision: expectedRevision },
                    packed,
                    { maxTimeMS: 5000 },
                )
            ).modifiedCount === 1
        );
    }
    async interrupted(kind: string, before: string, limit: number) {
        const rows = await this.collection
            .find({ scope: this.scope, kind, state: "running", deadlineAt: { $lt: before } }, { maxTimeMS: 5000 })
            .limit(Math.min(limit, 50))
            .toArray();
        return Promise.all(rows.map(async (row) => (await this.unpack(row))!));
    }
}
