import type { AdmittedSourceRelease, SourceReleaseReader } from "@bernouy/ulvia-sources";
import type { SourceReturnConnections } from "./connections";
import type { SourceBinaryBody } from "../../core/interfaces/invocation";
import type { GatewayResult } from "cms-gateway/invocation/interfaces/Invocation";
import type { GatewayRequestContext } from "cms-gateway/protocol/http/requestContext";
import type { ResolvedAddress } from "cms-gateway/invocation/node-http/addressPolicy";
import type { PinnedHttpRequest } from "cms-gateway/invocation/node-http/nodeHttpRequest";

export type SourceClientInvocationOptions = {
    readonly bindingId?: string;
    readonly idempotencyKey?: string;
    readonly binaryBody?: SourceBinaryBody;
    readonly requestContext?: GatewayRequestContext;
    readonly metadataOnly?: boolean;
    readonly signal?: AbortSignal;
} & (
    | { readonly authority: "source" }
    | { readonly authority: "delegated"; readonly delegation: { readonly ticket: string; readonly expiresAt: number } }
);
export interface SourceGatewayClientOptions {
    /** Code-owned admitted target API, including its exact verified ancestors. This is an expectation, not a grant. */
    readonly source: AdmittedSourceRelease;
    readonly sources: SourceReleaseReader;
    readonly connections: Pick<SourceReturnConnections, "get">;
    readonly installationId: string;
    readonly allowPrivateAddresses?: boolean;
    readonly resolveAddresses?: (hostname: string) => Promise<readonly ResolvedAddress[]>;
    readonly sendPinned?: (request: PinnedHttpRequest) => Promise<Response>;
    readonly firstByteTimeoutMs?: number;
    readonly inactivityTimeoutMs?: number;
    readonly now?: () => number;
}
export interface SourceGatewayClient {
    invoke(capabilityId: string, input: unknown, options: SourceClientInvocationOptions): Promise<GatewayResult>;
}

/** Gateway refusals, destination business errors and uncertain transport outcomes remain distinct. */
export class SourceGatewayClientError extends Error {
    constructor(
        readonly kind: "gateway" | "declared" | "transport" | "invalid_response",
        readonly code: string,
        readonly retryable: boolean,
        readonly status?: number,
        readonly output?: unknown,
        readonly requestId?: string,
    ) {
        super(`Source Gateway invocation failed: ${kind}:${code}`);
        this.name = "SourceGatewayClientError";
    }
}
