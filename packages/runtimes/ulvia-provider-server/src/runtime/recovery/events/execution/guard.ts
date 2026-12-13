import { EventDefinitions, EventsError } from "@bernouy/cms-events";
import type { EventServices, EventSubscription } from "@bernouy/cms-events";
import type { MongoEventsStore } from "@bernouy/cms-events/mongo";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { withSiteWriteFence } from "@bernouy/repository/upgrades";
import type { ProviderStores } from "../../../stores/providerStores";

export function guardEventStore(
    raw: MongoEventsStore,
    services: EventServices,
    stores: ProviderStores,
    siteId: string,
) {
    const mutations = [
        "putDefinition",
        "sealResource",
        "putPublication",
        "createSubscription",
        "replaceSubscription",
        "cancelSubscription",
        "stagePublicationBatch",
        "advancePublication",
    ];
    const guarded = new Proxy(raw, {
        get(target, property) {
            if (property === "putDefinition") {
                return async (record: Parameters<typeof raw.putDefinition>[0]) => {
                    await services.authority.assertSource(record);
                    return raw.putDefinition(record);
                };
            }
            if (property === "createSubscription" || property === "replaceSubscription") {
                return async (record: EventSubscription, revision?: number) => {
                    if (record.enabled && !record.deleted) {
                        const definition = await new EventDefinitions(services).get(record.definitionId);
                        if (definition.digest !== record.definitionDigest) {
                            throw new EventsError("DEFINITION_CONFLICT");
                        }
                        await services.authority.assertSource(definition);
                        if (
                            canonicalizeIJson(await services.authority.receiver(record.owner, record)) !==
                            canonicalizeIJson(record.target)
                        ) {
                            throw new EventsError("REVISION_CONFLICT");
                        }
                    }
                    return property === "createSubscription"
                        ? raw.createSubscription(record)
                        : raw.replaceSubscription(record, revision!);
                };
            }
            if (property === "putPublication") {
                return async (record: Parameters<typeof raw.putPublication>[0]) => {
                    const definition = await new EventDefinitions(services).get(record.definitionId, null, true);
                    await services.authority.assertSource(definition);
                    if (definition.retired && !(await raw.publication(record.id))) {
                        throw new EventsError("DEFINITION_RETIRED");
                    }
                    return raw.putPublication(record);
                };
            }
            const value = Reflect.get(target, property, target);
            return typeof value === "function" ? value.bind(target) : value;
        },
    });
    return withSiteWriteFence(guarded, stores.upgradeStorage, siteId, mutations, mutations);
}
