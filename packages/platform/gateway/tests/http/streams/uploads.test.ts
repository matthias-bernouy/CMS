import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import type { ClientRequest } from "node:http";
import { createServer } from "node:http";
import { pipeHttpBody } from "cms-gateway/invocation/node-http/pipeBody";
import { sendPinnedHttpRequest } from "cms-gateway/invocation/node-http/nodeHttpRequest";

test("upload byte refusal and aborted backpressure cancel once and remove borrowed listeners", async () => {
    for (const overflow of [false, true]) {
        const socket = new EventEmitter();
        let written = 0;
        let destroyed = false;
        Object.assign(socket, {
            write: () => {
                written++;
                return false;
            },
            destroy: () => {
                destroyed = true;
            },
        });
        let cancelled = 0;
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new Uint8Array(8));
            },
            cancel() {
                cancelled++;
                return new Promise<void>(() => {});
            },
        });
        const abort = new AbortController();
        const pending = pipeHttpBody(body, socket as ClientRequest, abort.signal, overflow ? 4 : 16);
        if (!overflow) {
            await Bun.sleep(0);
            abort.abort(new Error("upload cancelled"));
        }
        await expect(pending).rejects.toThrow(overflow ? "byte bound" : "upload cancelled");
        expect(written).toBe(overflow ? 0 : 1);
        expect(destroyed).toBe(true);
        expect(cancelled).toBe(1);
        expect(body.locked).toBe(false);
        for (const name of ["response", "drain", "error", "close"]) {
            expect(socket.listenerCount(name)).toBe(0);
        }
    }
});

test("a peer's early response cancels a stalled upload and preserves the response body", async () => {
    const sockets = new Set<object>();
    const server = createServer((_request, response) => {
        response.writeHead(413, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: "too large" }));
    });
    server.on("connection", (socket) => sockets.add(socket));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
        const address = server.address();
        if (!address || typeof address === "string") {
            throw new Error("Missing test port");
        }
        for (const knownLength of [false, true]) {
            let cancelled = false;
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(new Uint8Array([1]));
                },
                cancel() {
                    cancelled = true;
                    return new Promise<void>(() => {});
                },
            });
            const response = await sendPinnedHttpRequest({
                url: new URL(`http://127.0.0.1:${address.port}/upload`),
                address: { address: "127.0.0.1", family: 4 },
                method: "POST",
                headers: knownLength ? { "content-length": "100" } : {},
                body,
                maxBodyBytes: 100,
                signal: AbortSignal.timeout(1000),
            });
            expect(response.status).toBe(413);
            expect(await response.json()).toEqual({ error: "too large" });
            expect(cancelled).toBe(true);
            expect(body.locked).toBe(false);
        }
        expect(sockets.size).toBe(2);
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
});
