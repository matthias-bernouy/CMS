import { createHmac } from "node:crypto";
import { resolveSource } from "@bernouy/ulvia-sources";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { EventDefinitions, EventPublications, EventSubscriptions, EventsError, eventHash } from "@bernouy/cms-events";
import type { EventServices, EventSubscription } from "@bernouy/cms-events";
import { MongoEventsStore } from "@bernouy/cms-events/mongo";
import { MongoEventOutbox } from "@bernouy/cms-gateway/events/mongo";
import type { EventMessageContent } from "@bernouy/cms-gateway/events";
import type { ordinarySourceHostFixture } from "../source-host/fixture";
import { eventSourceMapping } from "../../../../packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/execution/events/target";
import { suspendedEventReceiver } from "../source-events/fixture";

type Context = Parameters<NonNullable<Parameters<typeof ordinarySourceHostFixture>[1]>>[0];
/** Seed genuine predecessor recipient snapshots and interrupted domain commits while the sole fixture host is stopped. */
export async function legacyEventState(context: Context) {
    const { db, snapshot, proposal, artifacts, sessionSecret } = context;
    const mapping = eventSourceMapping(proposal, snapshot)!;
    const reader = {
        get: async (id: string, version: string) =>
            artifacts.sources.find(({ release }) => release.sourceId === id && release.version === version) ?? null,
    };
    const access = await reader.get(
        "ulvia/cms.access",
        snapshot.plan.contracts.find(({ contractId }) => contractId === "ulvia/cms.access")!.version,
    );
    const api = await resolveSource(reader, access!);
    const store = await new MongoEventsStore(db, snapshot.scope.siteId).init();
    const outbox = await new MongoEventOutbox<EventMessageContent, EventSubscription>(
        db,
        "domain_event_outbox",
        eventHash,
        ({ payloadJson: _payload, ...metadata }) => metadata,
    ).init();
    const unused = async (): Promise<never> => {
        throw new Error("Event seed must not invoke application authority");
    };
    const services: EventServices = {
        store,
        outbox,
        now: Date.now,
        fingerprint: (value) =>
            createHmac("sha256", sessionSecret)
                .update("ulvia-event-publication/v1\0")
                .update(canonicalizeIJson(value))
                .digest("hex"),
        policy: {
            leaseMs: 30000,
            retryMs: 5000,
            maxAttempts: null,
            maxRetryMs: 3600000,
            receiptRetentionMs: 2592000000,
            retentionMs: 86400000,
            maxFanout: 64,
        },
        authority: {
            metadata: async () => ({
                version: api.release.version,
                capabilities: api.capabilities,
                events: api.events,
            }),
            schema: unused,
            source: unused,
            owner: unused,
            reader: unused,
            subscriber: unused,
            ancestry: unused,
            assertSource: async (definition) => {
                if (
                    definition.owner.namespace !== "ulvia/cms.access" ||
                    definition.owner.siteId !== snapshot.scope.siteId
                ) {
                    throw new EventsError("FORBIDDEN");
                }
            },
            receiver: async () => mapping.previous,
        },
    };
    const owner = {
        siteId: snapshot.scope.siteId,
        installationId: mapping.previous.installationId,
        namespace: "ulvia/cms.access",
    };
    const receiver = {
        siteId: snapshot.scope.siteId,
        installationId: mapping.previous.installationId,
        consumerContractId: "ulvia/cms.workflows",
    };
    const definition = await new EventDefinitions(services).resolve(owner, "account.created");
    const configuration = {
        definitionId: definition.id,
        definitionDigest: definition.digest,
        enabled: true,
        delivery: { contractId: "ulvia/cms.workflows", capabilityId: "events.receive" },
    };
    await new EventSubscriptions(services).create(receiver, "retained-native-event", configuration);
    await suspendedEventReceiver(db, "retained-native-event", "fixture-administrator");
    const input = {
        contractId: owner.namespace,
        eventType: "account.created",
        occurrenceId: crypto.randomUUID(),
        payloadJson: canonicalizeIJson({
            accountRef: crypto.randomUUID(),
            provider: "retained-fixture",
            createdAt: new Date().toISOString(),
        }),
    };
    const interrupted = new Proxy(store, {
        get(target, property) {
            if (property === "advancePublication") {
                return async () => {
                    throw new Error("TEST_INTERRUPTED_AFTER_OUTBOX_HANDOFF");
                };
            }
            const value = Reflect.get(target, property, target);
            return typeof value === "function" ? value.bind(target) : value;
        },
    });
    try {
        await new EventPublications({ ...services, store: interrupted }).publish(
            owner,
            definition.id,
            input.occurrenceId,
            input.payloadJson,
            ["a".repeat(64)],
        );
        throw new Error("Event seed did not interrupt its handoff");
    } catch (error) {
        if (!(error instanceof Error) || error.message !== "TEST_INTERRUPTED_AFTER_OUTBOX_HANDOFF") {
            throw error;
        }
    }
    const receiptId = eventHash({ owner, eventType: input.eventType, producerEventId: input.occurrenceId });
    const publication = (await db.collection<{ _id: string }>("event_publications").findOne({ _id: receiptId }))!;
    const record = await store.subscription(receiver, "retained-native-event");
    if (!record) {
        throw new Error("Missing retained subscription");
    }
    // The following unfinished head uses the domain's existing state shape and immutable next generation.
    await suspendedEventReceiver(db, "pending-native-event", "fixture-administrator");
    const head = await db.collection<{ _id: string }>("event_membership_heads").findOne({ _id: snapshot.scope.siteId });
    const sequence = head!.sequence + 1;
    const second = { ...record, id: "pending-native-event" };
    const key = eventHash({ owner: receiver, id: second.id });
    await db.collection<{ _id: string }>("event_membership_heads").updateOne(
        { _id: snapshot.scope.siteId, sequence: head!.sequence },
        {
            $set: {
                pending: {
                    key,
                    sequence,
                    before: null,
                    value: {
                        _id: key,
                        generation: sequence,
                        ownerKey: eventHash(receiver),
                        cancelled: false,
                        record: second,
                    },
                },
            },
        },
    );
    return { mapping, receiptId, publication, input, receiver, snapshot, proposal, original: record };
}
