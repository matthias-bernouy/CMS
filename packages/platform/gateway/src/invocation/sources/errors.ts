export type SourceGatewayErrorCode =
    | "invalid_route"
    | "stale_route"
    | "not_ready"
    | "installation_unavailable"
    | "limit_exceeded";

export class SourceGatewayError extends Error {
    constructor(
        readonly code: SourceGatewayErrorCode,
        message: string,
        options?: ErrorOptions,
    ) {
        super(message, options);
        this.name = "SourceGatewayError";
    }
}
