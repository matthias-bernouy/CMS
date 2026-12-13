import { ObjectId } from "mongodb";
import type { Collection, Db } from "mongodb";
import type { FieldCrypto, EncryptedBlob } from "@bernouy/envelope-crypto";
type Row = {
    scope: string;
    owner: string;
    id: string;
    revision: number;
    payload: EncryptedBlob;
    metadata: EncryptedBlob | null;
    head?: EncryptedBlob;
    leaseUntil?: number | null;
    leaseHost?: string | null;
    leaseEpoch?: string | null;
    usagePending?: boolean;
    leaseKind?: "run" | "workspace" | null;
};
export type PrivatePayloadCodec = {
    pack(text: string): Promise<string>;
    unpack(text: string): Promise<string>;
};
/** Encrypted payload includes its database/owner/resource binding to reject ciphertext substitution. */
export class PrivateRecords<T> {
    private readonly rows: Collection<Row>;
    constructor(
        db: Db,
        collection: string,
        private readonly scope: string,
        private readonly crypto: FieldCrypto,
        private readonly maximumBytes = 2 * 1024 * 1024,
        private readonly project: ((value: T) => unknown) | null = null,
        private readonly activity:
            | ((value: T) => {
                  leaseUntil: number | null;
                  leaseHost: string | null;
                  leaseEpoch: string | null;
                  usagePending: boolean;
                  leaseKind?: "run" | "workspace";
              })
            | null = null,
        private readonly headProjection: ((value: T) => unknown) | null = null,
        private readonly payloadCodec: PrivatePayloadCodec | null = null,
    ) {
        this.rows = db.collection(collection);
    }
    async init() {
        await this.rows.createIndex({ scope: 1, owner: 1, id: 1 }, { unique: true });
        if (this.activity) {
            await this.rows.createIndex({ scope: 1, leaseUntil: 1 });
            await this.rows.createIndex({ scope: 1, leaseKind: 1, leaseUntil: 1 });
            await this.rows.createIndex({ scope: 1, leaseHost: 1, leaseEpoch: 1, leaseUntil: 1 });
            await this.rows.createIndex({ scope: 1, usagePending: 1, _id: 1 });
        }
    }
    private async pack(owner: string, id: string, revision: number, value: T): Promise<Row> {
        const plain = JSON.stringify({ binding: [this.scope, owner, id], value });
        const text = this.payloadCodec ? await this.payloadCodec.pack(plain) : plain;
        if (Buffer.byteLength(text) > this.maximumBytes) {
            throw new Error("Private resource retention limit exceeded");
        }
        return {
            scope: this.scope,
            owner,
            id,
            revision,
            ...(this.activity ? this.activity(value) : {}),
            ...(this.headProjection
                ? {
                      head: await this.crypto.encrypt(
                          JSON.stringify({
                              binding: [this.scope, owner, id, revision, "head"],
                              value: this.headProjection(value),
                          }),
                      ),
                  }
                : {}),
            payload: await this.crypto.encrypt(text),
            metadata: this.project
                ? await this.crypto.encrypt(
                      JSON.stringify({ binding: [this.scope, owner, id, "metadata"], value: this.project(value) }),
                  )
                : null,
        };
    }
    private async unpack(row: Row): Promise<T> {
        const stored = await this.crypto.decrypt(row.payload);
        const content = JSON.parse(this.payloadCodec ? await this.payloadCodec.unpack(stored) : stored);
        if (JSON.stringify(content.binding) !== JSON.stringify([this.scope, row.owner, row.id])) {
            throw new Error("Private resource encryption binding mismatch");
        }
        return content.value as T;
    }
    async get(owner: string, id: string) {
        const row = await this.rows.findOne({ scope: this.scope, owner, id }, { maxTimeMS: 5000 });
        return row ? this.unpack(row) : null;
    }
    async head<U>(owner: string, id: string): Promise<U | null> {
        const row = await this.rows.findOne(
            { scope: this.scope, owner, id },
            { maxTimeMS: 5000, projection: { scope: 1, owner: 1, id: 1, revision: 1, head: 1 } },
        );
        if (!row) {
            return null;
        }
        if (!row.head) {
            throw new Error("Private lease metadata is missing");
        }
        const content = JSON.parse(await this.crypto.decrypt(row.head));
        if (JSON.stringify(content.binding) !== JSON.stringify([this.scope, owner, id, row.revision, "head"])) {
            throw new Error("Private lease metadata binding mismatch");
        }
        return content.value as U;
    }
    async insert(owner: string, id: string, revision: number, value: T) {
        try {
            await this.rows.insertOne(await this.pack(owner, id, revision, value));
            return true;
        } catch (error) {
            if (error && typeof error === "object" && "code" in error && error.code === 11000) {
                return false;
            }
            throw error;
        }
    }
    async replace(owner: string, id: string, revision: number, expected: number, value: T) {
        const row = await this.pack(owner, id, revision, value);
        return (
            (await this.rows.replaceOne({ scope: this.scope, owner, id, revision: expected }, row, { maxTimeMS: 5000 }))
                .modifiedCount === 1
        );
    }
    async interrupted(hostId: string, epoch: string, before: number, limit: number) {
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 2) {
            throw new Error("Invalid recovery batch");
        }
        const rows = await this.rows
            .find(
                {
                    scope: this.scope,
                    leaseKind: { $in: [null, "run"] },
                    $or: [
                        { leaseUntil: { $gt: 0, $lte: before } },
                        { leaseHost: hostId, leaseEpoch: { $ne: epoch }, leaseUntil: { $gt: 0 } },
                    ],
                },
                { maxTimeMS: 5000 },
            )
            .limit(limit)
            .toArray();
        return Promise.all(rows.map((row) => this.unpack(row)));
    }
    async unsettled(after: string | null, limit: number) {
        if (
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > 2 ||
            (after !== null && !/^[a-f0-9]{24}$/u.test(after))
        ) {
            throw new Error("Invalid metering page");
        }
        const rows = await this.rows
            .find(
                { scope: this.scope, usagePending: true, ...(after ? { _id: { $gt: new ObjectId(after) } } : {}) },
                { maxTimeMS: 5000 },
            )
            .sort({ _id: 1 })
            .limit(limit)
            .toArray();
        return {
            items: await Promise.all(rows.map((row) => this.unpack(row))),
            nextCursor: rows.length === limit ? rows.at(-1)!._id.toHexString() : null,
        };
    }
    async listMetadata<U>(owner: string, after: string | null, limit: number) {
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50 || (after?.length ?? 0) > 128) {
            throw new Error("Invalid resource page");
        }
        const rows = await this.rows
            .find(
                { scope: this.scope, owner, ...(after ? { id: { $gt: after } } : {}) },
                { maxTimeMS: 5000, projection: { scope: 1, owner: 1, id: 1, metadata: 1 } },
            )
            .sort({ id: 1 })
            .limit(limit + 1)
            .toArray();
        const nextCursor = rows.length > limit ? rows[limit - 1]!.id : null;
        return {
            items: await Promise.all(
                rows.slice(0, limit).map(async (row) => {
                    if (!row.metadata) {
                        throw new Error("Private metadata is missing");
                    }
                    const content = JSON.parse(await this.crypto.decrypt(row.metadata));
                    if (JSON.stringify(content.binding) !== JSON.stringify([this.scope, owner, row.id, "metadata"])) {
                        throw new Error("Private metadata binding mismatch");
                    }
                    return content.value as U;
                }),
            ),
            nextCursor,
        };
    }
}
