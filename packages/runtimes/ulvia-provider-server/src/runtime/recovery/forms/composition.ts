import { formsEventServices } from "./events";
import type { EventServices } from "@bernouy/cms-events";
import type { ProviderConnections } from "@bernouy/cms-gateway/provider/node";
import type { createProviderGateway } from "../../gateway/createProviderGateway";
import type { ProviderStores } from "../../stores/providerStores";
import { formsRuntime } from "./runtime";
import { predecessorFormsPrincipal } from "./principal";

/** Explicit predecessor composition until normal provisioning and startup cut over. */
export async function composeForms(options: {
    events?: EventServices;
    instanceId: string;
    providerId: string;
    stores: ProviderStores;
    gateway: Awaited<ReturnType<typeof createProviderGateway>>;
    connections: ProviderConnections;
}) {
    return formsRuntime(options.stores, predecessorFormsPrincipal(options.instanceId), (repository) =>
        options.events ? formsEventServices(options, options.events, repository) : undefined,
    );
}
