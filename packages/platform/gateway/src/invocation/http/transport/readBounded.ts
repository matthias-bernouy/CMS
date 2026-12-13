import { withAbort } from "cms-gateway/invocation/http/transport/withAbort";

/** Bounds bytes and time, cancelling a body reader when either limit is exceeded. */
export async function readBounded(
    response: Pick<Response, "body">,
    maximum: number,
    signal: AbortSignal,
): Promise<Uint8Array> {
    if (signal.aborted) {
        void response.body?.cancel(signal.reason).catch(() => undefined);
        throw signal.reason;
    }
    const reader = response.body?.getReader();
    if (!reader) {
        return new Uint8Array();
    }
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
        while (true) {
            const { done, value } = await withAbort(() => reader.read(), signal);
            if (done) {
                break;
            }
            if (!(value instanceof Uint8Array)) {
                throw new TypeError("HTTP body chunks must be bytes");
            }
            length += value.byteLength;
            if (length > maximum) {
                throw new TypeError("provider response exceeds the configured byte limit");
            }
            chunks.push(value);
        }
    } catch (error) {
        void reader.cancel(error).catch(() => undefined);
        throw error;
    } finally {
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
