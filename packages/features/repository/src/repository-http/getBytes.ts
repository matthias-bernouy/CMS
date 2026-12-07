import { repositoryErrorBody, RepositoryHttpError, RepositoryResponseTooLargeError } from "./errors";
import { repositoryTransportFailure, retryableRepositoryFailure } from "./failure";
export const MAX_REPOSITORY_RESPONSE_BYTES = 8 * 1024 * 1024;
export type RepositoryFetch = (url: URL, init: RequestInit) => Promise<Response>;

type ReadOptions = Readonly<{
    maxBytes?: number;
    accept?: string;
    request?: RepositoryFetch;
    signal?: AbortSignal;
    query?: Readonly<Record<string, unknown>>;
}>;

/** Safe reads share one ten-second budget, including bounded transient retries and response bodies. */
export async function getRepositoryBytes(
    base: URL,
    path: string,
    kind: string,
    options: ReadOptions = {},
): Promise<Uint8Array> {
    options.signal?.throwIfAborted();
    const deadline = Date.now() + 10_000;
    for (let attempt = 0; ; attempt++) {
        try {
            return await readAttempt(base, path, kind, options, Math.max(1, deadline - Date.now()));
        } catch (error) {
            if (
                options.signal?.aborted ||
                attempt >= 2 ||
                !retryableRepositoryFailure(error) ||
                Date.now() + 100 * 2 ** attempt >= deadline
            ) {
                throw error;
            }
            await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt));
        }
    }
}

async function readAttempt(
    base: URL,
    path: string,
    kind: string,
    options: ReadOptions,
    timeoutMs: number,
): Promise<Uint8Array> {
    options.signal?.throwIfAborted();
    const maxBytes = options.maxBytes ?? MAX_REPOSITORY_RESPONSE_BYTES;
    const startedAt = performance.now();
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const phase = `${kind} read`;
    const url = new URL(path, base);
    let response: Response;
    try {
        response = await (options.request ?? defaultRepositoryFetch)(url, {
            signal,
            redirect: "error",
            headers: {
                Accept: options.accept ?? "application/json",
                ...(options.query ? { "content-type": "application/json" } : {}),
            },
            ...(options.query ? { method: "QUERY", body: JSON.stringify(options.query) } : {}),
        });
    } catch (error) {
        throw repositoryTransportFailure(error, phase, url.origin, startedAt, signal);
    }
    if (!response.ok || !response.body) {
        throw new RepositoryHttpError(response.status, await repositoryErrorBody(response), {
            reason: "http",
            phase,
            origin: url.origin,
            status: response.status,
            durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
        });
    }
    const reader = response.body.getReader();
    const abort = () => {
        void reader.cancel(signal.reason).catch(() => undefined);
    };
    signal.addEventListener("abort", abort, { once: true });
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
        for (;;) {
            signal.throwIfAborted();
            const part = await reader.read();
            signal.throwIfAborted();
            if (part.done) {
                break;
            }
            length += part.value.byteLength;
            if (length > maxBytes) {
                throw new RepositoryResponseTooLargeError(`${kind} repository response too large`);
            }
            chunks.push(part.value);
        }
    } catch (error) {
        await reader.cancel(error).catch(() => undefined);
        if (error instanceof RepositoryResponseTooLargeError) {
            throw error;
        }
        throw repositoryTransportFailure(error, phase, url.origin, startedAt, signal);
    } finally {
        signal.removeEventListener("abort", abort);
        reader.releaseLock();
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes;
}

function defaultRepositoryFetch(url: URL, init: RequestInit): Promise<Response> {
    return fetch(url, init);
}
