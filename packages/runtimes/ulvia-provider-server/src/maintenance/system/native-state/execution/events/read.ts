import type { Db, Document } from "mongodb";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { EventTargetLocation, EventSourceTable } from "./interfaces";
import { EVENT_SOURCE_TABLES, parseEventLocation } from "./plan";
import { parseEventTarget } from "./target";

const EVENT_SOURCE_RECORD_BYTES = 4 * 1024 * 1024;
const recordFields = ["id", "revision", "owner", "delivery", "target"];
function eventRowProjection(table: EventSourceTable): Document {
    const prefix =
        table === "event_membership_heads"
            ? "pending.value.record"
            : table === "event_publications"
              ? "fanout.batch.record.deliveries.subscription"
              : table === "domain_event_outbox"
                ? "record.deliveries.subscription"
                : "record";
    return {
        _id: 1,
        siteId: 1,
        expiresAt: 1,
        cancelled: 1,
        "pending.value.cancelled": 1,
        ...(table === "event_membership_heads"
            ? { sequence: 1, "pending.sequence": 1, "pending.value.generation": 1 }
            : {}),
        "fanout.batch.record.siteId": 1,
        ...(table === "domain_event_outbox" ? { "record.siteId": 1 } : {}),
        ...Object.fromEntries(recordFields.map((field) => [`${prefix}.${field}`, 1])),
    };
}
export function eventSourceRows(db: Db, table: EventSourceTable) {
    return db.collection(table, {
        readPreference: "primary",
        readConcern: { level: "majority" },
        writeConcern: { w: "majority", j: true },
    });
}
export async function readEventRow(db: Db, table: EventSourceTable, id: string) {
    const rows = eventSourceRows(db, table);
    const head = await rows.findOne({ _id: id } as Document, {
        projection: { _id: 0, bytes: { $bsonSize: "$$ROOT" } },
        maxTimeMS: 2000,
    });
    if (!head) {
        return null;
    }
    if (!Number.isSafeInteger(head.bytes) || head.bytes > EVENT_SOURCE_RECORD_BYTES) {
        throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CORRUPT");
    }
    const row = await rows.findOne(
        { _id: id, $expr: { $lte: [{ $bsonSize: "$$ROOT" }, EVENT_SOURCE_RECORD_BYTES] } } as Document,
        { projection: eventRowProjection(table), maxTimeMS: 2000 },
    );
    if (!row) {
        throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CHANGED");
    }
    return row;
}

export function eventRowTargets(scope: SourceScope, table: EventSourceTable, row: Document) {
    if (
        typeof row._id !== "string" ||
        (table === "event_membership_heads"
            ? row._id !== scope.siteId
            : table === "event_subscriptions"
              ? row.record?.owner?.siteId !== scope.siteId
              : row.siteId !== scope.siteId)
    ) {
        throw new Error("SYSTEM_EVENT_SOURCE_SCOPE_MISMATCH");
    }
    const expiry = ["domain_event_outbox", "event_publications"].includes(table) ? row.expiresAt : null;
    if (expiry !== null && (!(expiry instanceof Date) || !Number.isSafeInteger(expiry.getTime()))) {
        throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CORRUPT");
    }
    const found: { location: EventTargetLocation; target: ReturnType<typeof parseEventTarget> }[] = [];
    const add = (record: Document, path: string) => {
        const target = parseEventTarget(record?.target);
        const owner = record.owner;
        if (
            !owner ||
            Object.keys(owner).sort().join(",") !== "consumerContractId,installationId,siteId" ||
            owner.siteId !== scope.siteId ||
            owner.installationId !== target.installationId ||
            owner.consumerContractId !== target.contractId ||
            !record.delivery ||
            Object.keys(record.delivery).sort().join(",") !== "capabilityId,contractId" ||
            record.delivery.contractId !== target.contractId ||
            record.delivery.capabilityId !== target.capabilityId
        ) {
            throw new Error("SYSTEM_EVENT_SOURCE_TARGET_MISMATCH");
        }
        found.push({
            target,
            location: parseEventLocation({
                table,
                id: row._id,
                path,
                subscriptionId: record.id,
                subscriptionRevision: record.revision,
                expiresAt: expiry?.getTime() ?? null,
            }),
        });
    };
    if (table === "event_subscriptions" || table === "event_subscription_history") {
        if (row.record !== undefined) {
            add(row.record, "record.target");
        } else if (table !== "event_subscriptions" || row.cancelled !== true) {
            throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CORRUPT");
        }
    } else if (table === "event_membership_heads") {
        if (!Number.isSafeInteger(row.sequence) || row.sequence < 0) {
            throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CORRUPT");
        }
        if (row.pending !== undefined) {
            if (
                !row.pending?.value ||
                row.pending.sequence !== row.sequence + 1 ||
                row.pending.value.generation !== row.pending.sequence ||
                typeof row.pending.value.cancelled !== "boolean"
            ) {
                throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CORRUPT");
            }
            if (row.pending.value.record !== undefined) {
                add(row.pending.value.record, "pending.value.record.target");
            } else if (row.pending.value.cancelled !== true) {
                throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CORRUPT");
            }
        }
    } else {
        const record = table === "event_publications" ? row.fanout?.batch?.record : row.record;
        if (record !== undefined && record !== null) {
            if (record.siteId !== scope.siteId || !Array.isArray(record.deliveries) || record.deliveries.length > 64) {
                throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CORRUPT");
            }
            for (const [index, delivery] of record.deliveries.entries()) {
                add(
                    delivery.subscription,
                    `${table === "event_publications" ? "fanout.batch.record" : "record"}.deliveries.${index}.subscription.target`,
                );
            }
        } else if (table === "domain_event_outbox") {
            throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CORRUPT");
        }
    }
    return found;
}

/** Indexed metadata cursors retain at most 50 headers. Each payload projection is preflight-bounded separately. */
export async function* scanEventTargets(db: Db, scope: SourceScope) {
    let count = 0;
    for (const table of EVENT_SOURCE_TABLES) {
        const cursor = eventSourceRows(db, table)
            .find({}, { projection: { _id: 1 }, maxTimeMS: 2000 })
            .sort({ _id: 1 })
            .batchSize(50);
        try {
            for await (const head of cursor) {
                if (++count > 20000 || typeof head._id !== "string") {
                    throw new Error("SYSTEM_EVENT_SOURCE_SCAN_BOUND");
                }
                const row = await readEventRow(db, table, head._id);
                if (!row) {
                    throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CHANGED");
                }
                yield* eventRowTargets(scope, table, row);
            }
        } finally {
            await cursor.close();
        }
    }
}
