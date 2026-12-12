import type { ClientRequest } from "node:http";
import { withAbort } from "../http/transport/withAbort";

/** Borrow one input reader; cancellation, socket failure and byte refusal release it promptly. */
export async function pipeHttpBody(
    body: ReadableStream<Uint8Array>,
    request: ClientRequest,
    signal: AbortSignal,
    maximum = Number.MAX_SAFE_INTEGER,
    response?: AbortSignal,
    expectedLength?: number,
): Promise<void> {
    const reader = body.getReader();
    const lifetime = response ? AbortSignal.any([signal, response]) : signal;
    let bytes = 0;
    const cancel = (reason: unknown) => {
        void reader.cancel(reason).catch(() => undefined);
    };
    const aborted = () => cancel(signal.reason);
    const failed = (error: Error) => cancel(error);
    signal.addEventListener("abort", aborted, { once: true });
    request.once("error", failed);
    try {
        while (true) {
            lifetime.throwIfAborted();
            const { done, value } = await withAbort(() => reader.read(), lifetime);
            if (done) {
                if (expectedLength !== undefined && bytes !== expectedLength) {
                    throw new TypeError("Source request body disagrees with its declared content length");
                }
                request.end();
                return;
            }
            if (!(value instanceof Uint8Array)) {
                throw new TypeError("Source request body contains a non-byte chunk");
            }
            bytes += value.byteLength;
            if (bytes > maximum) {
                throw new TypeError("Source request body exceeds its declared byte bound");
            }
            if (expectedLength !== undefined && bytes > expectedLength) {
                throw new TypeError("Source request body disagrees with its declared content length");
            }
            if (!request.write(value)) {
                await drain(request, lifetime);
            }
        }
    } catch (error) {
        cancel(error);
        if (response?.aborted && !signal.aborted) {
            // Partial uploads must never enter a keep-alive pool, even with a declared length.
            request.shouldKeepAlive = false;
            request.end();
            return;
        }
        request.destroy(error instanceof Error ? error : new Error("binary request stream failed"));
        throw error;
    } finally {
        signal.removeEventListener("abort", aborted);
        request.removeListener("error", failed);
        reader.releaseLock();
    }
}
function drain(request: ClientRequest, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            request.removeListener("drain", ready);
            request.removeListener("error", failed);
            request.removeListener("close", closed);
            signal.removeEventListener("abort", aborted);
        };
        const ready = () => {
            cleanup();
            resolve();
        };
        const failed = (error: unknown) => {
            cleanup();
            reject(error);
        };
        const closed = () => failed(new Error("HTTP request closed before draining"));
        const aborted = () => failed(signal.reason);
        request.once("drain", ready);
        request.once("error", failed);
        request.once("close", closed);
        signal.addEventListener("abort", aborted, { once: true });
        if (signal.aborted) {
            aborted();
        }
    });
}
