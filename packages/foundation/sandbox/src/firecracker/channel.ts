import { createConnection } from "node:net";
export async function connectChannel(path: string) {
    const socket = createConnection(path);
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let buffer = "";
    let bytes = 0;
    let failure: Error | undefined;
    let waiting: ReturnType<typeof Promise.withResolvers<void>> | undefined;
    const fail = (error: Error) => {
        failure ??= error;
        waiting?.reject(failure);
    };
    socket.on("error", fail);
    socket.on("close", () => fail(new Error("MicroVM control channel closed")));
    socket.on("data", (chunk) => {
        const data = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        bytes += data.byteLength;
        if (bytes > 6 * 1024 * 1024) {
            socket.destroy(new Error("MicroVM control byte limit exceeded"));
            return;
        }
        try {
            buffer += decoder.decode(data, { stream: true });
        } catch {
            socket.destroy(new Error("Invalid control UTF-8"));
            return;
        }
        waiting?.resolve();
    });
    const nextLine = async () => {
        for (;;) {
            if (failure) {
                throw failure;
            }
            const index = buffer.indexOf("\n");
            if (index >= 0) {
                const line = buffer.slice(0, index);
                buffer = buffer.slice(index + 1);
                bytes -= Buffer.byteLength(line) + 1;
                return line;
            }
            waiting = Promise.withResolvers<void>();
            try {
                await waiting.promise;
            } finally {
                waiting = undefined;
            }
        }
    };
    const write = async (text: string) => {
        if (failure) {
            throw failure;
        }
        if (text.length > 128 * 1024) {
            throw new Error("Control input limit exceeded");
        }
        await new Promise<void>((resolve, reject) =>
            socket.write(text, (error) => (error ? reject(error) : resolve())),
        );
    };
    socket.setTimeout(10000, () => socket.destroy(new Error("MicroVM control timeout")));
    try {
        await write("CONNECT 10001\n");
        if (!/^OK [0-9]+$/u.test((await nextLine()).trim())) {
            throw new Error("MicroVM vsock connection refused");
        }
        socket.setTimeout(0);
    } catch (error) {
        socket.destroy();
        throw error;
    }
    return {
        close() {
            fail(new Error("Retired microVM channel"));
            socket.destroy();
        },
        send: (value: unknown) => write(JSON.stringify(value) + "\n"),
        next: async () => JSON.parse(await nextLine()) as Record<string, unknown>,
    };
}
