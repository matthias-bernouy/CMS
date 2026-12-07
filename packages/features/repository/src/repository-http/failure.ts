import { RepositoryHttpError } from "./errors";

export type RepositoryFailureDetails = Readonly<{
    reason: "http" | "timeout" | "network" | "cancelled" | "busy";
    phase: string;
    status?: number;
    durationMs?: number;
    origin?: string;
}>;

/** Deliberately public transport facts; the original cause and wire bodies remain private. */
export class RepositoryUnavailableError extends Error {
    constructor(
        readonly failure: RepositoryFailureDetails,
        cause?: unknown,
    ) {
        super(repositoryFailureMessage(failure), { cause });
        this.name = "RepositoryUnavailableError";
    }
}

export function repositoryFailureDetails(cause: unknown): RepositoryFailureDetails | undefined {
    let current = cause;
    for (let depth = 0; depth < 8; depth++) {
        if (current instanceof RepositoryUnavailableError) {
            return current.failure;
        }
        if (current instanceof RepositoryHttpError) {
            return current.failure ?? { reason: "http", phase: "request", status: current.status };
        }
        if (!(current instanceof Error)) {
            return undefined;
        }
        current = current.cause;
    }
    return undefined;
}

export function repositoryFailureMessage(failure: RepositoryFailureDetails): string {
    const outcome =
        failure.reason === "http"
            ? `returned HTTP ${failure.status}`
            : failure.reason === "timeout"
              ? "timed out"
              : failure.reason === "cancelled"
                ? "was cancelled by its caller"
                : failure.reason === "busy"
                  ? "is busy: a storage lock is already held"
                  : "could not connect";
    const duration = failure.durationMs === undefined ? "" : ` after ${failure.durationMs} ms`;
    return `Repository ${failure.phase} ${outcome}${duration}.`;
}

export function repositoryTransportFailure(
    cause: unknown,
    phase: string,
    origin: string,
    startedAt: number,
    signal?: AbortSignal,
): RepositoryUnavailableError {
    const reason = signal?.aborted
        ? isTimeout(signal.reason)
            ? "timeout"
            : "cancelled"
        : isTimeout(cause)
          ? "timeout"
          : "network";
    return new RepositoryUnavailableError(
        { reason, phase, origin, durationMs: Math.max(0, Math.round(performance.now() - startedAt)) },
        cause,
    );
}

/** Only safe reads and status polling use this policy. Commands are never retried here. */
export function retryableRepositoryFailure(cause: unknown): boolean {
    const details = repositoryFailureDetails(cause);
    return (
        details?.reason === "network" ||
        details?.reason === "timeout" ||
        (details?.reason === "http" && [408, 425, 429, 500, 502, 503, 504].includes(details.status ?? 0))
    );
}

function isTimeout(value: unknown): boolean {
    return value !== null && typeof value === "object" && "name" in value && value.name === "TimeoutError";
}
