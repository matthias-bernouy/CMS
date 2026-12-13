import { AGENT_OPERATOR_CONTRACT } from "@bernouy/agents/diagnostics/operator";
import {
    loadSourceImplementations,
    selectImplementationBuilds,
    registerProviderHandlers,
} from "@bernouy/ulvia-sdk/provider";
import type { ImplementationRelease, ProviderRegistrationOptions } from "@bernouy/ulvia-sdk/provider";
import type { ProviderCapabilityRegistry } from "../../dispatch/registry";
import type { UlviaProviderFeatureServices } from "../../ports/index";
import { officialFeatureImplementations } from "./inventory";
import artifact from "../../../dist/generated/runtime.json";
import { formatOfficialCapabilityFailure } from "./errors";
import {
    CLUSTER_LOGS_CONTRACT_ID,
    CLUSTER_LOGS_SITE_ID,
    CLUSTER_LOGS_INSTANCE_ID,
} from "@bernouy/observability/cluster/feature";

let loaded: ReturnType<typeof loadSourceImplementations<UlviaProviderFeatureServices>> | undefined;

/** Shipped metadata is verified once; no source compilation or authored-asset IO occurs here. */
export function loadOfficialFeatures() {
    return (loaded ??= loadSourceImplementations(officialFeatureImplementations, artifact));
}

/** Mount only exact host-approved releases from the same inventory used to build the manifest. */
export async function registerOfficialFeatures(
    dispatcher: ProviderCapabilityRegistry,
    dependencies: UlviaProviderFeatureServices,
    releases: readonly ImplementationRelease[],
    options?: ProviderRegistrationOptions,
): Promise<void> {
    const implementations = releases.map(({ contractId, version, digest }) => ({ contractId, version, digest }));
    if (!implementations.length) {
        return;
    }
    if (!options) {
        throw new TypeError("Feature registration requires exact scope and durable execution options");
    }
    if (
        implementations.some(({ contractId }) =>
            [CLUSTER_LOGS_CONTRACT_ID, AGENT_OPERATOR_CONTRACT].includes(contractId),
        ) &&
        (implementations.some(
            ({ contractId }) => ![CLUSTER_LOGS_CONTRACT_ID, AGENT_OPERATOR_CONTRACT].includes(contractId),
        ) ||
            options.scope.siteId !== CLUSTER_LOGS_SITE_ID ||
            options.scope.instanceId !== CLUSTER_LOGS_INSTANCE_ID)
    ) {
        throw new TypeError("Cluster logs cannot be offered by a CMS instance");
    }
    const registration = {
        ...options,
        scope: { ...options.scope },
        implementations,
        formatCapabilityFailure: options.formatCapabilityFailure ?? formatOfficialCapabilityFailure,
    };
    const current = await loadOfficialFeatures();
    registerProviderHandlers(
        selectImplementationBuilds([current], implementations),
        dispatcher,
        dependencies,
        registration,
    );
}
