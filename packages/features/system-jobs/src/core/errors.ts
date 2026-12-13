export class SystemJobError extends Error {
    constructor(
        readonly code: "FORBIDDEN" | "NOT_FOUND" | "INVALID_INPUT" | "IDEMPOTENCY_CONFLICT" | "CORE_UNAVAILABLE",
        message = code,
    ) {
        super(message);
    }
}
