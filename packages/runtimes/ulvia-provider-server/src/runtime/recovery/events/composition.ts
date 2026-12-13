import { eventInitiators } from "./origins";
import { eventSourceInventory } from "./sources";
import { EventsError } from "@bernouy/cms-events";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type { createProviderGateway } from "../../gateway/createProviderGateway";
import type { ProviderStores } from "../../stores/providerStores";
import { eventsAuthority } from "./authority";
import { createEventRuntime } from "./execution/runtime";

export function composeEvents(options: {
    stores: ProviderStores;
    gateway: Awaited<ReturnType<typeof createProviderGateway>>;
    instanceId: string;
    providerId: string;
    administrator: (context: ProviderCapabilityInvocationContext) => Promise<string>;
}) {
    const { stores, gateway } = options;
    return createEventRuntime({
        stores,
        siteId: gateway.siteId,
        bind: (services) => {
            let refreshSources: ReturnType<typeof eventSourceInventory> | undefined;
            return {
                authority: eventsAuthority({ ...options, services }),
                initiators: eventInitiators({ ...options, services }),
                refreshSources: (limit) =>
                    (refreshSources ??= eventSourceInventory(stores, gateway, services()))(limit),
                async send(subscription, event, signal) {
                    const result = await gateway.invoker.invoke({
                        siteId: gateway.siteId,
                        contractId: subscription.delivery.contractId,
                        capabilityId: subscription.delivery.capabilityId,
                        input: event,
                        expectedTarget: {
                            installationId: subscription.target.installationId,
                            endpoint: subscription.target.endpoint,
                            accountId: subscription.target.accountId,
                            instanceId: subscription.target.instanceId,
                            version: subscription.target.version,
                            digest: subscription.target.digest,
                        },
                        signal,
                        actor: { kind: "system", serviceId: "cms-events-delivery" },
                    });
                    if (result.kind !== "success") {
                        throw new EventsError("CORE_UNAVAILABLE");
                    }
                    return result.output;
                },
            };
        },
    });
}
