export type SourceGatewayErrorCode =
    | "invalid_input"
    | "invalid_source_response"
    | "not_authorized"
    | "rate_limited"
    | "transport_failure"
    | "outcome_unknown"
    | "not_selected"
    | "unsupported_behavior"
    | "invalid_route"
    | "stale_route"
    | "not_ready"
    | "installation_unavailable"
    | "limit_exceeded";

export class SourceGatewayError extends Error {
    readonly requestId?: string;
    constructor(
        readonly code: SourceGatewayErrorCode,
        message: string,
        options?: ErrorOptions & { requestId?: string },
    ) {
        super(message, options);
        this.name = "SourceGatewayError";
        this.requestId = options?.requestId;
    }
}
