import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SubscriptionTarget } from "@bernouy/cms-gateway/events";
import type { OfficialSourceStateProposal } from "../../interfaces";

export type EventSourceProposal = Pick<
    OfficialSourceStateProposal,
    "instanceId" | "siteId" | "expectedSnapshotDigest" | "installations"
>;
export interface EventSourceMapping {
    readonly previous: SubscriptionTarget;
    readonly next: SubscriptionTarget;
}
export type EventSourceTable =
    | "event_subscriptions"
    | "event_subscription_history"
    | "event_membership_heads"
    | "event_publications"
    | "domain_event_outbox";
export interface EventTargetLocation {
    readonly table: EventSourceTable;
    readonly id: string;
    readonly path: string;
    readonly subscriptionId: string;
    readonly subscriptionRevision: number;
    readonly expiresAt: number | null;
}
export interface EventSourcePlan extends SourceScope {
    readonly format: "ulvia-official-event-source-plan/v1";
    readonly sourceSnapshotDigest: string;
    readonly mapping: EventSourceMapping | null;
    readonly locations: readonly EventTargetLocation[];
}
