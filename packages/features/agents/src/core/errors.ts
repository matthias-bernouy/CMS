export class AgentError extends Error {
    constructor(
        readonly code:
            | "INVALID_INPUT"
            | "FORBIDDEN"
            | "NOT_FOUND"
            | "REVISION_CONFLICT"
            | "BUSY"
            | "QUOTA_EXCEEDED"
            | "CORE_UNAVAILABLE",
        message: string = code,
    ) {
        super(message);
    }
}
