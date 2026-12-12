import { withAbort } from "./withAbort";

export function parseContentLength(value: string | null, maximum: number): number | undefined {
    if (value === null) {
        return undefined;
    }
    const length = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(length) || length < 0 || length > maximum) {
        throw new TypeError("provider content length is invalid");
    }
    return length;
}

export function boundedStream(
    prefetched: PrefetchedBody,
    maximum: number,
    abort: AbortController,
    inactivityTimeoutMs: number,
    signal: AbortSignal,
): ReadableStream<Uint8Array> {
    if (!prefetched.reader) {
        return new ReadableStream({ start: (controller) => controller.close() });
    }
    const reader = prefetched.reader;
    let length = 0;
    let first = prefetched.first;
    let finished = false;
    let output: ReadableStreamDefaultController<Uint8Array>;
    const cleanup = (cancel = false, reason?: unknown) => {
        if (finished) {
            return;
        }
        finished = true;
        signal.removeEventListener("abort", onAbort);
        if (cancel) {
            void reader.cancel(reason).catch(() => undefined);
        }
        reader.releaseLock();
    };
    const onAbort = () => {
        if (!finished) {
            cleanup(true, signal.reason);
            output.error(signal.reason);
        }
    };
    return new ReadableStream<Uint8Array>({
        start(controller) {
            output = controller;
            signal.addEventListener("abort", onAbort, { once: true });
            if (signal.aborted) {
                onAbort();
            }
        },
        async pull(controller) {
            if (finished) {
                return;
            }
            try {
                const next =
                    first ?? (await withAbort(() => readWithTimeout(reader, inactivityTimeoutMs, abort), signal));
                first = undefined;
                if (finished) {
                    return;
                }
                const { done, value } = next;
                if (done) {
                    if (prefetched.expectedLength !== undefined && length !== prefetched.expectedLength) {
                        throw new TypeError("provider response disagrees with its declared content length");
                    }
                    cleanup();
                    controller.close();
                    return;
                }
                length += value.byteLength;
                if (length > maximum) {
                    throw new TypeError("provider response exceeds gateway limit");
                }
                if (prefetched.expectedLength !== undefined && length > prefetched.expectedLength) {
                    throw new TypeError("provider response disagrees with its declared content length");
                }
                controller.enqueue(value);
            } catch (error) {
                if (!finished) {
                    cleanup(true, error);
                    abort.abort(error);
                    controller.error(error);
                }
            }
        },
        cancel(reason) {
            cleanup(true, reason);
            abort.abort(reason);
        },
    });
}

type PrefetchedBody = {
    readonly expectedLength?: number;
    readonly reader?: ReadableStreamDefaultReader<Uint8Array>;
    readonly first?:
        | { readonly done: false; readonly value: Uint8Array }
        | { readonly done: true; readonly value?: Uint8Array };
};

export function emptyPrefetch(body: ReadableStream<Uint8Array> | null): PrefetchedBody {
    if (body) {
        void body.cancel().catch(() => undefined);
    }
    return {};
}

export async function prefetchBody(
    body: ReadableStream<Uint8Array> | null,
    signal: AbortSignal,
    contentLength: number | undefined,
): Promise<PrefetchedBody> {
    if (!body) {
        if (contentLength && contentLength > 0) {
            throw new TypeError("provider closed before its first response byte");
        }
        return {};
    }
    const reader = body.getReader();
    try {
        const first = await withAbort(() => reader.read(), signal);
        if (first.done && contentLength && contentLength > 0) {
            throw new TypeError("provider closed before its first response byte");
        }
        return { reader, first, ...(contentLength === undefined ? {} : { expectedLength: contentLength }) };
    } catch (error) {
        void reader.cancel(error).catch(() => undefined);
        reader.releaseLock();
        throw error;
    }
}

async function readWithTimeout(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    timeoutMs: number,
    abort: AbortController,
) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            reader.read(),
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => {
                    const error = new DOMException("Provider stream was inactive", "TimeoutError");
                    abort.abort(error);
                    reject(error);
                }, timeoutMs);
            }),
        ]);
    } finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
}
