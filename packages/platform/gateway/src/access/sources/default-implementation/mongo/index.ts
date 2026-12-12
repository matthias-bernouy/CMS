import type { Db, Collection, Filter } from "mongodb";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import type {
    SourceDelegationStore,
    SourceDelegationRecord,
    SourceDelegationReference,
} from "../../interfaces/delegation";
import type { SourceDelegationBucket } from "../../interfaces/documents";
import {
    delegationTime,
    parseSourceDelegationRecord,
    sourceDelegationReference,
    SOURCE_DELEGATION_LIMITS as limits,
} from "../../core/records";
import { requestId } from "cms-gateway/protocol/source/fields";
import {
    sourceDelegationHeaderProjection,
    sourceDelegationBodyProjection,
    sourceDelegationBucketIsValid,
} from "./expressions";
import {
    delegationBucketKey,
    SOURCE_DELEGATION_BUCKET,
    sourceDelegationEntry,
    newDelegationBucket,
    readDelegationHeader,
    readDelegationBody,
} from "./documents";
import { rootAdmission, appendDelegationRoot, closeDelegationRoot } from "./mutations";

/** One native tenant/site bucket, atomic root/counter limits, projected bounded reads. TTL is cleanup only. */
export class MongoSourceDelegationStore implements SourceDelegationStore {
    private readonly rows: Collection<SourceDelegationBucket>;
    private readonly scope: SourceScope;
    constructor(db: Db, scope: SourceScope) {
        assertSourceScope(scope, scope);
        this.scope = Object.freeze({ instanceId: scope.instanceId, siteId: scope.siteId });
        this.rows = db.collection<SourceDelegationBucket>("cms_source_delegations");
    }
    async init() {
        await this.rows.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    }
    private async header(now?: number, hash?: string) {
        const value = await this.rows.findOne(
            { _id: delegationBucketKey(this.scope) },
            { projection: sourceDelegationHeaderProjection(now, hash) },
        );
        return value ? readDelegationHeader(this.scope, value) : null;
    }
    private currentFilter(): Filter<SourceDelegationBucket> {
        return {
            _id: delegationBucketKey(this.scope),
            ...this.scope,
            format: SOURCE_DELEGATION_BUCKET,
            revision: { $gte: 1, $lt: Number.MAX_SAFE_INTEGER },
            $expr: sourceDelegationBucketIsValid,
        };
    }
    async create(value: SourceDelegationRecord, now: number): Promise<boolean> {
        const record = parseSourceDelegationRecord(this.scope, value);
        delegationTime(now);
        if (record.createdAt > now || record.expiresAt <= now) {
            return false;
        }
        const entry = sourceDelegationEntry(record);
        for (let attempt = 0; attempt < 3; attempt++) {
            const header = await this.header(now, record.hash);
            if (!header) {
                try {
                    await this.rows.insertOne(newDelegationBucket(this.scope, entry));
                    return true;
                } catch (error) {
                    if (!error || typeof error !== "object" || !("code" in error) || error.code !== 11000) {
                        throw error;
                    }
                }
                continue;
            }
            if (
                header.summary.liveCount >= limits.activeRoots ||
                header.summary.live.some(({ hash }) => hash === record.hash)
            ) {
                return false;
            }
            const filter = this.currentFilter();
            filter.$expr = { $and: [sourceDelegationBucketIsValid, rootAdmission(now, entry.hash)] };
            if ((await this.rows.updateOne(filter, appendDelegationRoot(now, entry))).modifiedCount === 1) {
                return true;
            }
        }
        throw new Error("Native Source delegation bucket creation did not settle");
    }
    async get(value: SourceDelegationReference, now: number) {
        const reference = sourceDelegationReference(this.scope, value);
        delegationTime(now);
        const header = await this.header(now, reference.hash);
        const entry = header?.summary.live[0];
        if (!header || !entry) {
            return null;
        }
        const body = await this.rows.findOne(
            {
                ...this.currentFilter(),
                entries: {
                    $elemMatch: {
                        hash: entry.hash,
                        requestId: entry.requestId,
                        recordDigest: entry.recordDigest,
                        createdAt: entry.createdAt,
                        expiresAt: entry.expiresAt,
                        bytes: entry.bytes,
                    },
                },
            },
            { projection: sourceDelegationBodyProjection(reference.hash) },
        );
        return body ? readDelegationBody(this.scope, header, reference.hash, body) : null;
    }
    async consume(value: SourceDelegationReference, now: number, bytes: number): Promise<boolean> {
        const reference = sourceDelegationReference(this.scope, value);
        delegationTime(now);
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > limits.requestBytes) {
            return false;
        }
        const header = await this.header(now, reference.hash);
        const entry = header?.summary.live[0];
        if (!entry || entry.calls >= limits.calls || entry.usedBytes + bytes > limits.requestBytes) {
            return false;
        }
        const result = await this.rows.updateOne(
            {
                ...this.currentFilter(),
                entries: {
                    $elemMatch: {
                        hash: reference.hash,
                        requestId: entry.requestId,
                        createdAt: { $lte: now },
                        expiresAt: { $gt: now },
                        calls: { $lt: limits.calls },
                        usedBytes: { $lte: limits.requestBytes - bytes },
                    },
                },
            },
            { $inc: { "entries.$.calls": 1, "entries.$.usedBytes": bytes, revision: 1 } },
        );
        return result.modifiedCount === 1;
    }
    async close(value: SourceDelegationReference, id: string): Promise<void> {
        const reference = sourceDelegationReference(this.scope, value);
        requestId(id);
        const header = await this.header(undefined, reference.hash);
        if (!header?.summary.live.some((entry) => entry.requestId === id)) {
            return;
        }
        await this.rows.updateOne(
            { ...this.currentFilter(), entries: { $elemMatch: { hash: reference.hash, requestId: id } } },
            closeDelegationRoot(reference.hash, id),
        );
    }
}
