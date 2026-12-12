import type { AdmittedContractRelease, CapabilityDefinition } from "@bernouy/ulvia-sources/language";
import type { CompiledHttpBinding } from "@bernouy/ulvia-sources/language/bindings";
import type {
    GatewayInvoker,
    GatewayTransportRequest,
    GatewayTransportResponse,
} from "cms-gateway/invocation/interfaces/Invocation";

export interface GatewayHttpRouteRequest {
    readonly siteId: string;
    readonly contractId: string;
    readonly method: string;
    readonly path: string;
}
export interface GatewayHttpRoute {
    readonly capability: CapabilityDefinition;
    readonly binding: CompiledHttpBinding;
    readonly bindingId?: string;
    readonly pathValues: Readonly<Record<string, string>>;
}
export interface GatewayHttpInvoker extends GatewayInvoker {
    resolveContract(value: { siteId: string; contractId: string }): Promise<AdmittedContractRelease>;
}
export interface GatewayHttpTransportRequest extends GatewayTransportRequest {
    readonly binding: CompiledHttpBinding;
}
export interface GatewayHttpTransportResponse extends GatewayTransportResponse {
    readonly status: number;
}
