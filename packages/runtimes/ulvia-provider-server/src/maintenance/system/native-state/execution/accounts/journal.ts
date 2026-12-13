import { MongoServerError } from "mongodb";
import type { Db, Document } from "mongodb";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { sourceStateScope, sourceStateScopeKey } from "../intent";
import { boundedAccountRecord } from "./records";
import { accountSourcePlanDigest, parseAccountSourcePlan } from "./plan";
import type { AccountSourcePlan } from "./plan";

export interface StoredAccountSourcePlan {
    readonly plan: AccountSourcePlan;
    readonly digest: string;
    readonly completed: boolean;
}
/** Fixed reviewed association intent, separate from normal startup and from later user edits. */
export class AccountSourceJournal {
    private readonly rows;
    private readonly scope;
    private readonly id;
    constructor(db: Db, scope: SourceScope) {
        this.scope = sourceStateScope({ instanceId: scope.instanceId, siteId: scope.siteId });
        this.id = sourceStateScopeKey(this.scope);
        this.rows = db.collection("cms_source_account_transitions", {
            readPreference: "primary",
            readConcern: { level: "majority" },
            writeConcern: { w: "majority", j: true },
        });
    }
    async read(): Promise<StoredAccountSourcePlan | null> {
        const row = await boundedAccountRecord(this.rows, this.id, "ulvia-official-account-source-record/v1", 5);
        if (!row) {
            return null;
        }
        if (typeof row.canonicalJson !== "string" || typeof row.completed !== "boolean") {
            throw new Error("SYSTEM_ACCOUNT_SOURCE_INTENT_CORRUPT");
        }
        const plan = parseAccountSourcePlan(this.scope, parseStrictJson(row.canonicalJson, 8192, 8));
        const digest = accountSourcePlanDigest(plan);
        if (canonicalizeIJson(plan) !== row.canonicalJson || digest !== row.digest) {
            throw new Error("SYSTEM_ACCOUNT_SOURCE_INTENT_CORRUPT");
        }
        return deepFreeze({ plan, digest, completed: row.completed });
    }
    async prepare(plan: AccountSourcePlan) {
        plan = parseAccountSourcePlan(this.scope, plan);
        const digest = accountSourcePlanDigest(plan);
        const previous = await this.read();
        if (previous) {
            return this.same(previous, digest);
        }
        try {
            await this.rows.insertOne({
                _id: this.id,
                format: "ulvia-official-account-source-record/v1",
                canonicalJson: canonicalizeIJson(plan),
                digest,
                completed: false,
            } as Document);
        } catch (error) {
            if (!(error instanceof MongoServerError) || error.code !== 11000) {
                throw error;
            }
            const raced = await this.read();
            if (!raced) {
                throw new Error("SYSTEM_ACCOUNT_SOURCE_INTENT_CHANGED");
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
                throw new Error("SYSTEM_ACCOUNT_SOURCE_INTENT_CHANGED");
            }
        }
    }
    private same(previous: StoredAccountSourcePlan, digest: string) {
        if (previous.digest !== digest) {
            throw new Error("SYSTEM_ACCOUNT_SOURCE_INTENT_CONFLICT");
        }
        return previous;
    }
}
