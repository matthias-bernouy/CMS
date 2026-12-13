import { createHash } from "node:crypto";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import type { EventSourcePlan, EventTargetLocation, EventSourceTable } from "./interfaces";
import { parseEventTarget } from "./target";

export const EVENT_SOURCE_PLAN_BYTES = 8 * 1024 * 1024;
export const EVENT_SOURCE_TARGETS = 8192;
export const EVENT_SOURCE_TABLES: readonly EventSourceTable[] = [
    "domain_event_outbox",
    "event_membership_heads",
    "event_publications",
    "event_subscription_history",
    "event_subscriptions",
];
export const eventSourcePlanDigest = (plan: EventSourcePlan) =>
    `sha256:${createHash("sha256").update("ulvia-official-event-source-plan/v1\0").update(canonicalizeIJson(plan, 16)).digest("hex")}`;
export const eventLocationKey = (location: EventTargetLocation) =>
    `${location.table}\0${location.id}\0${location.path}`;

export function parseEventLocation(value: unknown): EventTargetLocation {
    const row = value as EventTargetLocation;
    if (
        !row ||
        Object.keys(row).sort().join(",") !== "expiresAt,id,path,subscriptionId,subscriptionRevision,table" ||
        !EVENT_SOURCE_TABLES.includes(row.table) ||
        typeof row.id !== "string" ||
        (row.table === "event_membership_heads" ? row.id !== "default" : !/^[a-f0-9]{64}$/u.test(row.id)) ||
        typeof row.subscriptionId !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(row.subscriptionId) ||
        !Number.isSafeInteger(row.subscriptionRevision) ||
        row.subscriptionRevision < 1 ||
        (row.expiresAt !== null &&
            (!Number.isSafeInteger(row.expiresAt) || row.expiresAt < 0 || row.expiresAt > 8_640_000_000_000_000))
    ) {
        throw new Error("SYSTEM_EVENT_SOURCE_LOCATION_INVALID");
    }
    const path =
        row.table === "event_membership_heads"
            ? /^pending\.value\.record\.target$/u
            : row.table === "domain_event_outbox"
              ? /^record\.deliveries\.(?:[0-9]|[1-5][0-9]|6[0-3])\.subscription\.target$/u
              : row.table === "event_publications"
                ? /^fanout\.batch\.record\.deliveries\.(?:[0-9]|[1-5][0-9]|6[0-3])\.subscription\.target$/u
                : /^record\.target$/u;
    if (
        !path.test(row.path) ||
        (row.expiresAt === null) !== !["domain_event_outbox", "event_publications"].includes(row.table)
    ) {
        throw new Error("SYSTEM_EVENT_SOURCE_LOCATION_INVALID");
    }
    return row;
}

export function parseEventSourcePlan(scope: SourceScope, value: unknown): EventSourcePlan {
    const row = parseStrictJson(canonicalizeIJson(value, 16), EVENT_SOURCE_PLAN_BYTES, 16) as EventSourcePlan;
    assertSourceScope(scope, row);
    if (
        !row ||
        scope.siteId !== "default" ||
        Object.keys(row).sort().join(",") !== "format,instanceId,locations,mapping,siteId,sourceSnapshotDigest" ||
        row.format !== "ulvia-official-event-source-plan/v1" ||
        !/^sha256:[a-f0-9]{64}$/u.test(row.sourceSnapshotDigest) ||
        !Array.isArray(row.locations) ||
        row.locations.length > EVENT_SOURCE_TARGETS ||
        (row.mapping === null && row.locations.length !== 0)
    ) {
        throw new Error("SYSTEM_EVENT_SOURCE_PLAN_INVALID");
    }
    if (row.mapping !== null) {
        if (!row.mapping || Object.keys(row.mapping).sort().join(",") !== "next,previous") {
            throw new Error("SYSTEM_EVENT_SOURCE_PLAN_INVALID");
        }
        parseEventTarget(row.mapping.previous);
        parseEventTarget(row.mapping.next);
        if (canonicalizeIJson(row.mapping.previous) === canonicalizeIJson(row.mapping.next)) {
            throw new Error("SYSTEM_EVENT_SOURCE_PLAN_INVALID");
        }
    }
    let previous: string | undefined;
    for (const entry of row.locations) {
        const key = eventLocationKey(parseEventLocation(entry));
        if (previous !== undefined && key <= previous) {
            throw new Error("SYSTEM_EVENT_SOURCE_PLAN_INVALID");
        }
        previous = key;
    }
    return deepFreeze(row);
}
