import { GatewayError } from "@bernouy/cms-gateway";
import { CapabilityClientCatalogue, collectClientContracts } from "@bernouy/cms-gateway/client";
import type { ClientContext } from "@bernouy/cms-gateway/client";
import type { SourceTargetPin } from "@bernouy/cms-gateway/source";
import type { ExecutionGateway } from "./sources";

/** Keep native targets private. Each prepared call owns the exact route used for its permission check. */
export function executionCatalogue(gateway: ExecutionGateway, authorize?: (context: ClientContext) => Promise<void>) {
    const create = (capture?: (target: SourceTargetPin) => void) =>
        new CapabilityClientCatalogue({
            contracts: async (context, contractId) => {
                await authorize?.(context);
                const ids = contractId ? [contractId] : await gateway.selectedIds();
                return collectClientContracts(ids, async (id) => {
                    const { expectedTarget, ...api } = await gateway.invoker.resolveContract({
                        siteId: gateway.siteId,
                        contractId: id,
                    });
                    if (id === contractId) {
                        capture?.(expectedTarget);
                    }
                    return api;
                });
            },
        });
    const catalogue = create();
    return {
        read: catalogue.read.bind(catalogue),
        contracts: catalogue.contracts.bind(catalogue),
        async prepare(contractId: string, capabilityId: string, context: ClientContext) {
            let expectedTarget: SourceTargetPin | undefined;
            const lookup = create((target) => {
                expectedTarget = target;
            });
            const [description] = (await lookup.read({ contractId, capabilityId }, context)).items;
            if (!description) {
                return null;
            }
            if (
                !expectedTarget ||
                expectedTarget.requested.sourceId !== contractId ||
                expectedTarget.requested.version !== description.version ||
                description.id !== capabilityId
            ) {
                throw new GatewayError("stale_route", "Missing or inconsistent execution target");
            }
            return { description, expectedTarget };
        },
    };
}
