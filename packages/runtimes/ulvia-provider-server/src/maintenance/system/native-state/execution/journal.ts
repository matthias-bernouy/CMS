import { MongoServerError } from "mongodb";
import type { Db } from "mongodb";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { OfficialSourceStateProposal } from "../interfaces";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { sourceStateIntentHeader, sourceStateIntentValid } from "./projection";
import type { SourceStateIntentHeader } from "./projection";
import {
    sourceStateScope,
    sourceStateScopeKey,
    sourceStateIntentDigest,
    sourceStateApprovalTime,
    captureSourceStateIntent,
    SOURCE_STATE_INTENT_BYTES,
} from "./intent";
import type { StoredOfficialSourceStateIntent } from "./intent";

interface IntentDocument {
    _id: string;
    format: string;
    bytes: number;
    digest: string;
    canonicalJson: string;
    completed: boolean;
}
/** One durable reviewed intent per native cutover realm; approval time survives every partial-write restart. */
export class MongoOfficialSourceStateJournal {
    readonly #rows;
    readonly #scope;
    readonly #id;
    constructor(
        db: Db,
        scope: SourceScope,
        private readonly clock: () => string,
    ) {
        this.#scope = sourceStateScope(scope);
        this.#id = sourceStateScopeKey(this.#scope);
        this.#rows = db.collection<IntentDocument>("cms_source_state_transitions", {
            readPreference: "primary",
            readConcern: { level: "majority" },
            writeConcern: { w: "majority", j: true },
        });
    }
    async read(): Promise<StoredOfficialSourceStateIntent | null> {
        for (let attempt = 0; attempt < 3; attempt++) {
            const header = await this.#rows.findOne<SourceStateIntentHeader>(
                { _id: this.#id },
                { projection: sourceStateIntentHeader, maxTimeMS: 2000 },
            );
            if (!header) {
                return null;
            }
            if (
                header.valid !== true ||
                !Number.isSafeInteger(header.bytes) ||
                header.bytes < 1 ||
                header.bytes > SOURCE_STATE_INTENT_BYTES ||
                typeof header.digest !== "string" ||
                !/^sha256:[a-f0-9]{64}$/u.test(header.digest) ||
                typeof header.completed !== "boolean"
            ) {
                throw new Error("SYSTEM_SOURCE_STATE_INTENT_CORRUPT");
            }
            const row = await this.#rows.findOne(
                {
                    _id: this.#id,
                    digest: header.digest,
                    bytes: header.bytes,
                    completed: header.completed,
                    $expr: sourceStateIntentValid,
                },
                { projection: { _id: 0, canonicalJson: 1 }, maxTimeMS: 2000 },
            );
            if (!row) {
                continue;
            }
            if (
                typeof row.canonicalJson !== "string" ||
                Buffer.byteLength(row.canonicalJson) !== header.bytes ||
                sourceStateIntentDigest(row.canonicalJson) !== header.digest
            ) {
                throw new Error("SYSTEM_SOURCE_STATE_INTENT_CORRUPT");
            }
            const intent = captureSourceStateIntent(
                parseStrictJson(row.canonicalJson, SOURCE_STATE_INTENT_BYTES, 40),
                this.#scope,
            );
            if (canonicalizeIJson(intent) !== row.canonicalJson) {
                throw new Error("SYSTEM_SOURCE_STATE_INTENT_CORRUPT");
            }
            return deepFreeze({ intent, digest: header.digest, completed: header.completed });
        }
        throw new Error("SYSTEM_SOURCE_STATE_INTENT_CHANGED");
    }
    async prepare(value: OfficialSourceStateProposal): Promise<StoredOfficialSourceStateIntent> {
        const proposal = parseStrictJson(
            canonicalizeIJson(value, 40),
            8 * 1024 * 1024,
            40,
        ) as OfficialSourceStateProposal;
        const intent = captureSourceStateIntent(
            {
                format: "ulvia-official-source-state-intent/v1",
                ...this.#scope,
                proposal,
                approvedAt: sourceStateApprovalTime(this.clock()),
                approvedBy: "operator:source-state-v1",
            },
            this.#scope,
        );
        const existing = await this.read();
        if (existing) {
            return this.sameProposal(existing, proposal);
        }
        const canonicalJson = canonicalizeIJson(intent);
        const digest = sourceStateIntentDigest(canonicalJson);
        try {
            await this.#rows.insertOne({
                _id: this.#id,
                format: "ulvia-official-source-state-intent-record/v1",
                bytes: Buffer.byteLength(canonicalJson),
                digest,
                canonicalJson,
                completed: false,
            });
            return deepFreeze({ intent, digest, completed: false });
        } catch (error) {
            if (!(error instanceof MongoServerError) || error.code !== 11000) {
                throw error;
            }
            const winner = await this.read();
            if (!winner) {
                throw new Error("SYSTEM_SOURCE_STATE_INTENT_CHANGED");
            }
            return this.sameProposal(winner, proposal);
        }
    }
    async complete(digest: string) {
        if (!/^sha256:[a-f0-9]{64}$/u.test(digest)) {
            throw new Error("SYSTEM_SOURCE_STATE_INTENT_INVALID");
        }
        const before = await this.read();
        if (before?.digest !== digest) {
            throw new Error("SYSTEM_SOURCE_STATE_INTENT_CHANGED");
        }
        if (before.completed) {
            return;
        }
        const canonicalJson = canonicalizeIJson(before.intent);
        const changed = await this.#rows.updateOne(
            {
                _id: this.#id,
                digest,
                completed: false,
                canonicalJson,
                bytes: Buffer.byteLength(canonicalJson),
                $expr: sourceStateIntentValid,
            },
            { $set: { completed: true } },
            { maxTimeMS: 2000 },
        );
        if (changed.matchedCount === 1) {
            return;
        }
        const current = await this.read();
        if (current?.digest !== digest || !current.completed) {
            throw new Error("SYSTEM_SOURCE_STATE_INTENT_CHANGED");
        }
    }
    private sameProposal(current: StoredOfficialSourceStateIntent, proposal: OfficialSourceStateProposal) {
        if (canonicalizeIJson(current.intent.proposal) !== canonicalizeIJson(proposal)) {
            throw new Error("SYSTEM_SOURCE_STATE_INTENT_CONFLICT");
        }
        return current;
    }
}
