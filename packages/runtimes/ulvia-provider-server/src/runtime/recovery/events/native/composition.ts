import { EventsError } from "@bernouy/cms-events";
import { sourceTargetPin } from "@bernouy/cms-gateway/source";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { createNativeSourceGateway } from "../../../gateway/native/sources";
import type { ProviderStores } from "../../../stores/providerStores";
import { createEventRuntime } from "../execution/runtime";
import { nativeEventsAuthority } from "./authority";
import { nativeEventInitiators } from "./initiators";
import { nativeEventInventory } from "./inventory";

/** Native business publication and delivery never resolve an aggregate Contract/Provider route. */
export function composeNativeEvents(
    stores: ProviderStores,
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>,
    authorityId: string,
) {
    return createEventRuntime({
        stores,
        siteId: gateway.scope.siteId,
        bind: (services) => ({
            authority: nativeEventsAuthority(gateway, authorityId, stores.db),
            initiators: nativeEventInitiators(stores, gateway, authorityId, services),
            refreshSources: nativeEventInventory(gateway, services),
            async send(subscription, event, signal) {
                const selected = await gateway.routes.resolve(gateway.scope, subscription.delivery.contractId);
                const current = await services().authority.receiver(subscription.owner, subscription);
                if (!selected || canonicalizeIJson(current) !== canonicalizeIJson(subscription.target)) {
                    throw new EventsError("REVISION_CONFLICT");
                }
                const result = await gateway.invoker.invoke({
                    ...gateway.scope,
                    sourceId: subscription.delivery.contractId,
                    capabilityId: subscription.delivery.capabilityId,
                    input: event,
                    expectedTarget: sourceTargetPin(selected),
                    signal,
                    actor: { kind: "system", serviceId: "cms-events-delivery" },
                    eventCausation: event.causation,
                });
                if (result.kind !== "success") {
                    throw new EventsError("CORE_UNAVAILABLE");
                }
                return result.output;
            },
        }),
    });
}
