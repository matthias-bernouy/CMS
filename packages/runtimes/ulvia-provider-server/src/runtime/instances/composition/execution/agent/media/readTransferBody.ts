import { WorkspaceBridgeRefusal } from "@bernouy/sandbox/worker";
/** Drain at most 4 MiB within one 15-second read lease, including stalled bodies and early cancellation. */
export async function readTransferBody(stream: ReadableStream<Uint8Array>, parent: AbortSignal) {
    const signal = AbortSignal.any([parent, AbortSignal.timeout(15000)]),
        reader = stream.getReader(),
        buffer = Buffer.alloc(4 * 1024 ** 2);
    let length = 0;
    const cancel = () => {
        void reader.cancel().catch(() => {});
    };
    signal.addEventListener("abort", cancel, { once: true });
    try {
        for (;;) {
            signal.throwIfAborted();
            const part = await reader.read();
            if (part.done) {
                break;
            }
            if (length + part.value.byteLength > buffer.byteLength) {
                throw new WorkspaceBridgeRefusal("Binary response exceeds the 4 MiB transfer bound.");
            }
            buffer.set(part.value, length);
            length += part.value.byteLength;
        }
        signal.throwIfAborted();
        return Buffer.from(buffer.subarray(0, length));
    } finally {
        signal.removeEventListener("abort", cancel);
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}
