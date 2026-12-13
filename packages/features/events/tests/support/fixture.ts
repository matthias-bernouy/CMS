import { admitSourceRelease, resolveSource, sourceHostname } from "@bernouy/ulvia-sources";
import type { ResolvedSource } from "@bernouy/ulvia-sources";
import type { UlviaSchema } from "@bernouy/ulvia-sources/language/schema";
import { createHmac } from "node:crypto";
import type { Db } from "mongodb";
import { MongoEventsStore } from "@bernouy/cms-events/mongo";
import { EventDefinitions, EventPublications, EventSubscriptions, eventHash, EventsError } from "@bernouy/cms-events";
import type { EventServices } from "@bernouy/cms-events";
import { MongoEventOutbox } from "@bernouy/cms-gateway/events/mongo";
import { DurableDeliveryWorker, validateEventReceipt } from "@bernouy/cms-gateway/events";
import type { EventMessageContent, EventMessage } from "@bernouy/cms-gateway/events";
import type { EventSubscription } from "@bernouy/cms-events";
export async function fixture(
    db: Db,
    overrides: Record<string, UlviaSchema> = {},
    filterKeys: Record<string, readonly string[]> = {},
    siteId = "site-a",
) {
    const admission = await admitSourceRelease(
        {
            kind: "source",
            protocol: "ulvia-source/v1",
            schemaDialect: "ulvia-schema/v1",
            sourceId: "test/payments",
            hostname: await sourceHostname("test/payments"),
            publishedAt: "2026-12-13T00:00:00Z",
            requires: [],
            connection: {
                buildVersionRange: "^1.0.0",
                configuration: { type: "object", properties: {}, required: [] },
                credentialSlots: [],
                endpoint: { allowedOrigins: ["https://payments.example"] },
            },
            publisherId: "test",
            name: "Payments",
            version: "1.0.0",
            capabilities: [],
            events: ["payment.succeeded", "order.paid", "one", "two", "three", ...Object.keys(overrides)]
                .map((id) => ({
                    id,
                    schema: overrides[id] ?? schema,
                    sensitive: false,
                    ...(filterKeys[id] ? { filterKeys: filterKeys[id] } : {}),
                }))
                .filter((entry, index, rows) => rows.findIndex((other) => other.id === entry.id) === index),
        },
        { get: async () => null },
    );
    const source = await resolveSource({ get: async () => null }, admission);
    let now = Date.now();
    const store = new MongoEventsStore(db, siteId);
    await store.init();
    const outbox = await new MongoEventOutbox<EventMessageContent, EventSubscription>(
        db,
        "domain_event_outbox",
        eventHash,
        ({ payloadJson: _payload, ...metadata }) => metadata,
    ).init();
    const producer = { siteId, installationId: "producer", namespace: "test/payments" };
    const receiver = { siteId, installationId: "receiver", consumerContractId: "test/automation" };
    const services: EventServices = {
        store,
        outbox,
        now: () => now,
        fingerprint: (value) => createHmac("sha256", "test-instance-key").update(JSON.stringify(value)).digest("hex"),
        policy: {
            leaseMs: 30000,
            retryMs: 5,
            maxAttempts: 3,
            receiptRetentionMs: 2592000000,
            retentionMs: 86400000,
            maxFanout: 64,
        },
        authority: {
            source: async () => producer,
            metadata: async () => eventMetadata(source),
            schema: async () => {
                throw new EventsError("INVALID_INPUT");
            },
            owner: async () => producer,
            reader: async () => producer,
            subscriber: async () => receiver,
            assertSource: async (definition) => {
                if (definition.owner.siteId !== siteId) {
                    throw new EventsError("FORBIDDEN");
                }
            },
            receiver: async (owner, config) => ({
                installationId: owner.installationId,
                contractId: config.delivery.contractId,
                capabilityId: config.delivery.capabilityId,
                version: "1.0.0",
                digest: `sha256:${"b".repeat(64)}`,
                endpoint: "https://receiver.example",
                accountId: "account",
                instanceId: "instance",
            }),
            ancestry: async () => [],
        },
    };
    const worker = (send: (event: EventMessage) => Promise<unknown>) =>
        new DurableDeliveryWorker({
            siteId,
            events: outbox,
            policy: services.policy,
            now: services.now,
            active: async (subscription: EventSubscription) => {
                const current = await store.subscription(subscription.owner, subscription.id);
                return Boolean(current && !current.deleted && current.enabled);
            },
            authorize: async () => true,
            envelope: (record, intent): EventMessage => ({
                ...record.event,
                deliveryId: intent.id,
                subscriptionId: intent.subscription.id,
                subscriptionRevision: intent.subscription.revision,
                consumerContractId: intent.subscription.owner.consumerContractId,
            }),
            validateReceipt: validateEventReceipt,
            send: async (_subscription, event, _signal) => send(event),
        });
    return {
        db,
        source,
        services,
        store,
        outbox,
        producer,
        receiver,
        worker,
        definitions: new EventDefinitions(services),
        publications: new EventPublications(services),
        subscriptions: new EventSubscriptions(services),
        advance: (ms: number) => {
            now += ms;
        },
    };
}
export function eventMetadata(value: ResolvedSource) {
    return { version: value.release.version, capabilities: value.capabilities, events: value.events };
}
export const schema = {
    type: "object",
    properties: { id: { type: "string", maxLength: 64 }, secret: { type: "string", maxLength: 128, sensitive: true } },
    required: ["id", "secret"],
};
