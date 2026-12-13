import { MongoServerError } from "mongodb";
import type { Db, Document } from "mongodb";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { EventSourcePlan } from "./interfaces";
import { sourceStateScope, sourceStateScopeKey } from "../intent";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { EVENT_SOURCE_PLAN_BYTES, eventSourcePlanDigest, parseEventSourcePlan } from "./plan";

export interface StoredEventSourcePlan {
    readonly plan: EventSourcePlan;
    readonly digest: string;
    readonly completed: boolean;
}
/** Retain recipient coordinates only. Business payloads, filters, credentials and receipt fingerprints never enter the journal. */
export class EventSourceJournal {
    private readonly rows;
    private readonly scope;
    private readonly id;
    constructor(db: Db, scope: SourceScope) {
        this.scope = sourceStateScope({ instanceId: scope.instanceId, siteId: scope.siteId });
        this.id = sourceStateScopeKey(this.scope);
        this.rows = db.collection("cms_source_event_transitions", {
            readPreference: "primary",
            readConcern: { level: "majority" },
            writeConcern: { w: "majority", j: true },
        });
    }
    async read(): Promise<StoredEventSourcePlan | null> {
        const valid = {
            $and: [
                { $eq: ["$format", "ulvia-official-event-source-record/v1"] },
                { $lte: [{ $bsonSize: "$$ROOT" }, EVENT_SOURCE_PLAN_BYTES + 8192] },
                { $eq: [{ $size: { $objectToArray: "$$ROOT" } }, 6] },
            ],
        };
        const head = await this.rows.findOne({ _id: this.id } as Document, {
            projection: { _id: 0, valid },
            maxTimeMS: 2000,
        });
        if (!head) {
            return null;
        }
        if (head.valid !== true) {
            throw new Error("SYSTEM_EVENT_SOURCE_INTENT_CORRUPT");
        }
        const row = await this.rows.findOne({ _id: this.id, $expr: valid } as Document, { maxTimeMS: 2000 });
        if (
            !row ||
            typeof row.canonicalJson !== "string" ||
            typeof row.completed !== "boolean" ||
            !Number.isSafeInteger(row.bytes) ||
            row.bytes !== Buffer.byteLength(row.canonicalJson) ||
            row.bytes > EVENT_SOURCE_PLAN_BYTES
        ) {
            throw new Error("SYSTEM_EVENT_SOURCE_INTENT_CORRUPT");
        }
        const plan = parseEventSourcePlan(this.scope, parseStrictJson(row.canonicalJson, EVENT_SOURCE_PLAN_BYTES, 16));
        const digest = eventSourcePlanDigest(plan);
        if (canonicalizeIJson(plan, 16) !== row.canonicalJson || digest !== row.digest) {
            throw new Error("SYSTEM_EVENT_SOURCE_INTENT_CORRUPT");
        }
        return deepFreeze({ plan, digest, completed: row.completed });
    }
    async prepare(value: EventSourcePlan) {
        const plan = parseEventSourcePlan(this.scope, value);
        const digest = eventSourcePlanDigest(plan);
        const existing = await this.read();
        if (existing) {
            return this.same(existing, digest);
        }
        const canonicalJson = canonicalizeIJson(plan, 16);
        try {
            await this.rows.insertOne({
                _id: this.id,
                format: "ulvia-official-event-source-record/v1",
                canonicalJson,
                bytes: Buffer.byteLength(canonicalJson),
                digest,
                completed: false,
            } as Document);
        } catch (error) {
            if (!(error instanceof MongoServerError) || error.code !== 11000) {
                throw error;
            }
            const raced = await this.read();
            if (!raced) {
                throw new Error("SYSTEM_EVENT_SOURCE_INTENT_CHANGED");
            }
            return this.same(raced, digest);
        }
        return deepFreeze({ plan, digest, completed: false });
    }
    async complete(digest: string) {
        const result = await this.rows.updateOne(
            { _id: this.id, digest, completed: false } as Document,
            { $set: { completed: true } },
            { maxTimeMS: 2000 },
        );
        if (result.matchedCount !== 1) {
            const current = await this.read();
            if (!current?.completed || current.digest !== digest) {
                throw new Error("SYSTEM_EVENT_SOURCE_INTENT_CHANGED");
            }
        }
    }
    private same(previous: StoredEventSourcePlan, digest: string) {
        if (previous.digest !== digest) {
            throw new Error("SYSTEM_EVENT_SOURCE_INTENT_CONFLICT");
        }
        return previous;
    }
}
