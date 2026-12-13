import { createHmac } from "node:crypto";
import { EventDefinitions, EventPublications, EventSubscriptions, eventHash } from "@bernouy/cms-events";
import type { EventServices, EventSubscription, EventsAuthority, EventInitiators } from "@bernouy/cms-events";
import { MongoEventsStore } from "@bernouy/cms-events/mongo";
import { DurableDeliveryWorker, validateEventReceipt } from "@bernouy/cms-gateway/events";
import type { EventMessageContent, EventMessage } from "@bernouy/cms-gateway/events";
import { MongoEventOutbox } from "@bernouy/cms-gateway/events/mongo";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { ProviderStores } from "../../../stores/providerStores";
import { guardEventStore } from "./guard";

export async function createEventRuntime(options: {
    stores: ProviderStores;
    siteId: string;
    bind(services: () => EventServices): {
        authority: EventsAuthority;
        initiators: EventInitiators;
        refreshSources(limit: number): Promise<void>;
        send(subscription: EventSubscription, event: EventMessage, signal: AbortSignal): Promise<unknown>;
    };
}) {
    const { stores, siteId } = options;
    const raw = new MongoEventsStore(stores.db, siteId);
    await raw.init();
    const outbox = await new MongoEventOutbox<EventMessageContent, EventSubscription>(
        stores.db,
        "domain_event_outbox",
        eventHash,
        ({ payloadJson: _payload, ...metadata }) => metadata,
    ).init();
    const policy = {
        leaseMs: 30000,
        retryMs: 5000,
        maxAttempts: null,
        maxRetryMs: 3600000,
        receiptRetentionMs: 2592000000,
        retentionMs: 86400000,
        maxFanout: 64,
    };
    let services: EventServices;
    const bound = options.bind(() => services);
    services = {
        store: raw,
        outbox,
        policy,
        now: Date.now,
        fingerprint: (value) =>
            createHmac("sha256", stores.runtimeSessionSecret)
                .update("ulvia-event-publication/v1\0")
                .update(canonicalizeIJson(value))
                .digest("hex"),
        authority: bound.authority,
        initiators: bound.initiators,
    };
    Object.assign(services, { store: guardEventStore(raw, services, stores, siteId) });
    const abort = new AbortController();
    const worker = new DurableDeliveryWorker<EventMessageContent, EventSubscription, EventMessage>({
        siteId: siteId,
        events: outbox,
        policy,
        now: Date.now,
        active: async (subscription) => {
            const current = await raw.subscription(subscription.owner, subscription.id);
            return Boolean(current && !current.deleted && current.enabled);
        },
        authorize: async (subscription) => {
            const definition = await new EventDefinitions(services).get(subscription.definitionId, null, true);
            await services.authority.assertSource(definition);
            const current = await services.authority.receiver(subscription.owner, subscription);
            return (
                definition.digest === subscription.definitionDigest &&
                canonicalizeIJson(current) === canonicalizeIJson(subscription.target)
            );
        },
        envelope: (record, intent) => ({
            ...record.event,
            deliveryId: intent.id,
            subscriptionId: intent.subscription.id,
            subscriptionRevision: intent.subscription.revision,
            consumerContractId: intent.subscription.owner.consumerContractId,
        }),
        validateReceipt: validateEventReceipt,
        send: (subscription, event, signal) => bound.send(subscription, event, AbortSignal.any([signal, abort.signal])),
        onFailure: (metadata) => stores.logger.warn("events.delivery.failed", metadata),
    });
    const publications = new EventPublications(services);
    const refreshSources = bound.refreshSources;
    return {
        services,
        definitions: new EventDefinitions(services),
        subscriptions: new EventSubscriptions(services),
        publications,
        async recover(limit: number) {
            await refreshSources(limit);
            await publications.recover(limit);
            let count = 0;
            while (!abort.signal.aborted && count < limit && (await worker.runOne())) {
                count++;
            }
            return count;
        },
        async stop() {
            abort.abort();
        },
    };
}
