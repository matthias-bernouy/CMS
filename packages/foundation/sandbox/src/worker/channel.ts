import type { Socket } from "node:net";
/** One authenticated connection, bounded frames/aggregate queue and transport backpressure. */
export function workerChannel(socket: Socket) {
    let buffer = Buffer.alloc(0),
        failure: Error | undefined;
    let pending: ReturnType<typeof Promise.withResolvers<void>> | undefined;
    const fail = (error: Error) => {
        failure ??= error;
        pending?.reject(failure);
    };
    const data = (bytes: Buffer) => {
        if (buffer.byteLength + bytes.byteLength > 2 * 1024 * 1024) {
            buffer = Buffer.alloc(0);
            socket.destroy(new Error("Worker frame byte ceiling exceeded"));
            return;
        }
        buffer = Buffer.concat([buffer, bytes]);
        pending?.resolve();
    };
    const closed = () => fail(new Error("Worker connection closed; operation may require reconciliation"));
    socket.on("data", data);
    socket.on("error", fail);
    socket.on("close", closed);
    return {
        async next(): Promise<Record<string, unknown>> {
            for (;;) {
                const end = buffer.indexOf(10);
                if (end >= 0) {
                    const line = new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, end));
                    buffer = buffer.subarray(end + 1);
                    const value = JSON.parse(line);
                    if (!value || typeof value !== "object" || Array.isArray(value)) {
                        throw new Error("Invalid worker frame");
                    }
                    return value;
                }
                if (failure) {
                    throw failure;
                }
                pending = Promise.withResolvers<void>();
                try {
                    await pending.promise;
                } finally {
                    pending = undefined;
                }
            }
        },
        async send(value: unknown) {
            if (failure) {
                throw failure;
            }
            const body = JSON.stringify(value) + "\n";
            if (Buffer.byteLength(body) > 2 * 1024 * 1024) {
                throw new Error("Worker frame byte ceiling exceeded");
            }
            await new Promise<void>((resolve, reject) =>
                socket.write(body, (error) => (error ? reject(error) : resolve())),
            );
        },
        close() {
            fail(new Error("Retired worker channel"));
            socket.destroy();
        },
    };
}
