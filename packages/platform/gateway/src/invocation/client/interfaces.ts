import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import type { GatewayActor } from "cms-gateway/invocation/interfaces/Invocation";

export type ClientContext = Readonly<{ siteId: string; actor: GatewayActor; signal?: AbortSignal }>;
export type ClientCatalogueRequest = Readonly<{
    contractId?: string;
    capabilityId?: string;
    query?: string;
    cursor?: string;
    limit?: number;
    includeInput?: boolean;
}>;
export type ClientCatalogueOptions = Readonly<{
    contracts(context: ClientContext, contractId?: string): Promise<readonly AdmittedContractRelease[]>;
}>;
