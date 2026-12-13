import type { Db, Document } from "mongodb";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { EventSourceMapping, EventTargetLocation } from "./interfaces";
import { eventSourceRows, eventRowTargets, readEventRow } from "./read";

/** A driver projection and all target fields fence one exact recipient; field order never controls CAS. */
export async function inspectEventLocation(
    db: Db,
    scope: SourceScope,
    location: EventTargetLocation,
    mapping: EventSourceMapping,
    now: number,
) {
    const row = await readEventRow(db, location.table, location.id);
    if (!row) {
        if (location.expiresAt !== null && location.expiresAt <= now) {
            return "expired" as const;
        }
        throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CHANGED");
    }
    const current = eventRowTargets(scope, location.table, row).find(
        ({ location: entry }) => entry.path === location.path,
    );
    if (!current || canonicalizeIJson(current.location) !== canonicalizeIJson(location)) {
        throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CHANGED");
    }
    if (canonicalizeIJson(current.target) === canonicalizeIJson(mapping.previous)) {
        return "previous" as const;
    }
    if (canonicalizeIJson(current.target) === canonicalizeIJson(mapping.next)) {
        return "next" as const;
    }
    throw new Error("SYSTEM_EVENT_SOURCE_TARGET_CHANGED");
}

export async function replaceEventTarget(
    db: Db,
    scope: SourceScope,
    location: EventTargetLocation,
    mapping: EventSourceMapping,
) {
    const record = location.path.slice(0, -".target".length);
    let target: Document | string = "$$ROOT";
    for (const segment of location.path.split(".")) {
        target = /^[0-9]+$/u.test(segment)
            ? { $arrayElemAt: [target, Number(segment)] }
            : { $getField: { field: segment, input: target } };
    }
    const filter: Document = {
        _id: location.id,
        [`${record}.id`]: location.subscriptionId,
        [`${record}.revision`]: location.subscriptionRevision,
        [`${record}.owner.siteId`]: scope.siteId,
        [`${record}.owner.installationId`]: mapping.previous.installationId,
        [`${record}.owner.consumerContractId`]: mapping.previous.contractId,
        [`${record}.delivery.contractId`]: mapping.previous.contractId,
        [`${record}.delivery.capabilityId`]: mapping.previous.capabilityId,
        $expr: { $eq: [{ $size: { $objectToArray: target } }, Object.keys(mapping.previous).length] },
    };
    for (const [field, value] of Object.entries(mapping.previous)) {
        filter[`${location.path}.${field}`] = value;
    }
    if (location.table === "event_membership_heads") {
        filter._id = scope.siteId;
    } else if (location.table !== "event_subscriptions") {
        filter.siteId = scope.siteId;
    }
    if (location.expiresAt !== null) {
        filter.expiresAt = new Date(location.expiresAt);
    }
    const result = await eventSourceRows(db, location.table).updateOne(
        filter,
        { $set: { [location.path]: mapping.next } },
        { maxTimeMS: 2000 },
    );
    if (result.matchedCount !== 1) {
        throw new Error("SYSTEM_EVENT_SOURCE_RECORD_CHANGED");
    }
}
