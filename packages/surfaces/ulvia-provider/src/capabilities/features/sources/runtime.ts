import { AGENT_OPERATOR_CONTRACT } from "@bernouy/agents/diagnostics/operator";
import { createSource, loadSources } from "@bernouy/ulvia-sdk/runtime";
import type { SourceRuntimeOptions, SourceRuntime } from "@bernouy/ulvia-sdk/runtime";
import type { SourceReference } from "@bernouy/ulvia-sources";
import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import {
    CLUSTER_LOGS_CONTRACT_ID,
    CLUSTER_LOGS_SITE_ID,
    CLUSTER_LOGS_INSTANCE_ID,
} from "@bernouy/observability/cluster/feature";
import type { UlviaProviderFeatureServices } from "../../../ports/index";
import { officialSourceBindings } from "./definitions";
import { captureOfficialSourceOptions } from "./options";
import { formatOfficialCapabilityFailure } from "../errors";
import artifact from "../../../../dist/generated/runtime.json";
import { ProviderCapabilityDispatchError } from "@bernouy/cms-gateway/provider/server";
import { localizeOfficialError } from "../../../dispatch/errors/localize";

let loaded: ReturnType<typeof loadSources<UlviaProviderFeatureServices>> | undefined;

/** Code-owned metadata is verified once; this loader constructs no services, listeners or adapters. */
export function loadOfficialSourceInventory() {
    return (loaded ??= loadSources(officialSourceBindings, artifact));
}

/** Mount exactly one Source; the host retains current authority, persistence, lifecycle and listening. */
export async function createOfficialSource(
    value: SourceReference,
    dependencies: UlviaProviderFeatureServices,
    configuration: SourceRuntimeOptions,
): Promise<SourceRuntime> {
    const pin = parseSourceReference(value);
    const options = captureOfficialSourceOptions(configuration);
    if (
        (pin.sourceId === CLUSTER_LOGS_CONTRACT_ID || pin.sourceId === AGENT_OPERATOR_CONTRACT) &&
        (options.scope.instanceId !== CLUSTER_LOGS_INSTANCE_ID || options.scope.siteId !== CLUSTER_LOGS_SITE_ID)
    ) {
        throw new TypeError("Operator Sources cannot be offered by a CMS instance");
    }
    const inventory = await loadOfficialSourceInventory();
    const build = inventory.implementations.find(
        ({ source }) =>
            source.release.sourceId === pin.sourceId &&
            source.release.version === pin.version &&
            source.digest === pin.digest,
    );
    if (!build) {
        throw new TypeError("Unsupported official Source execution pin");
    }
    return createSource(build, dependencies, {
        ...options,
        ...(options.executeKeyed
            ? {
                  executeKeyed: async (invocation, execute) => {
                      try {
                          return await options.executeKeyed!(invocation, execute);
                      } catch (error) {
                          // Private receipts retain codes/statuses only. Reconstruct presentation after every fresh grant/replay.
                          if (error instanceof ProviderCapabilityDispatchError) {
                              throw localizeOfficialError(
                                  error,
                                  invocation.contractId,
                                  invocation.capabilityId,
                                  invocation.context,
                              );
                          }
                          throw error;
                      }
                  },
              }
            : {}),
        formatCapabilityFailure: options.formatCapabilityFailure ?? formatOfficialCapabilityFailure,
    });
}
