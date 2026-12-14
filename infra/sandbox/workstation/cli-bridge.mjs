import { createServer } from "node:net";
import { chmod, rm } from "node:fs/promises";
const methods = new Set([
    "search",
    "discover",
    "contracts",
    "describe",
    "help",
    "call",
    "searchDocumentation",
    "readDocumentation",
]);
export async function serveCli({ bridge, execution, current }) {
    const path = "/tmp/ulvia-sdk.sock";
    await rm(path, { force: true });
    const sockets = new Set();
    const server = createServer({ allowHalfOpen: true }, (socket) => {
        if (sockets.size >= 8) {
            socket.destroy();
            return;
        }
        sockets.add(socket);
        socket.on("error", () => {});
        socket.on("close", () => sockets.delete(socket));
        socket.setTimeout(120000, () => socket.destroy());
        let input = "",
            received = false;
        socket.on("data", (bytes) => {
            input += bytes;
            if (Buffer.byteLength(input) > 70000 || received) {
                socket.destroy();
                return;
            }
            if (!input.endsWith("\n")) {
                return;
            }
            received = true;
            void (async () => {
                try {
                    const value = JSON.parse(input);
                    if (
                        !value ||
                        Object.keys(value).length !== 3 ||
                        !methods.has(value.method) ||
                        !Array.isArray(value.args) ||
                        !current() ||
                        value.executionId !== current()
                    ) {
                        throw new Error("No current execution authority");
                    }
                    const result = await execution.run(value.executionId, () => bridge(value.method, value.args));
                    if (value.executionId !== current()) {
                        throw new Error("Execution authority expired");
                    }
                    const text = JSON.stringify({ value: result, error: null });
                    if (Buffer.byteLength(text) > 262144) {
                        throw new Error("SDK result too large; request focused fields");
                    }
                    socket.end(text);
                } catch {
                    socket.end(
                        JSON.stringify({
                            value: null,
                            error: "SDK request refused; inspect current execution and actual resource state",
                        }),
                    );
                }
            })();
        });
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(path, resolve);
    });
    await chmod(path, 0o600);
    return {
        retire() {
            for (const socket of sockets) {
                socket.destroy();
            }
        },
    };
}
