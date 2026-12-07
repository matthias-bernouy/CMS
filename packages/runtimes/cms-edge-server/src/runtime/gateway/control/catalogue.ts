import type { CapabilityGateway } from "@bernouy/cms-gateway";
import { collectClientContracts } from "@bernouy/cms-gateway/client";
import type { ClientContext } from "@bernouy/cms-gateway/client";

/** Preserve ordinary Gateway authorization of the selected-contract list on every request. */
export class ControlClientCatalogue {
    constructor(private readonly gateway: Pick<CapabilityGateway, "invoke" | "resolveContract">) {}
    async list(context: ClientContext, contractId?: string) {
        const result = await this.gateway.invoke({
            ...context,
            contractId: "ulvia/cms.installations",
            capabilityId: "list-provider-installations",
            input: {},
        });
        if (result.kind !== "success") {
            throw new Error("Selected contract catalogue is unavailable");
        }
        const selections = (result.output as { selections: { contractId: string }[] }).selections;
        const ids = [...new Set(selections.map(({ contractId }) => contractId))];
        return collectClientContracts(contractId && ids.includes(contractId) ? [contractId] : ids, (contractId) =>
            this.gateway.resolveContract({ siteId: context.siteId, contractId }),
        );
    }
}
