import { expect, test } from "bun:test";
import { readBounded } from "cms-gateway/invocation/http/transport/readBounded";
import { prefetchBody, boundedStream } from "cms-gateway/invocation/http/transport/binaryResponse";

const bytes = (length: number) => new Uint8Array(length);

test("JSON response readers release their locks on EOF, size refusal and stalled cancellation", async () => {
    const complete = new Response("true");
    expect(await readBounded(complete, 4, new AbortController().signal)).toHaveLength(4);
    expect(complete.body!.locked).toBe(false);
    for (const oversized of [false, true]) {
        const abort = new AbortController();
        let cancelled = false;
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                if (oversized) {
                    controller.enqueue(bytes(5));
                }
            },
            cancel() {
                cancelled = true;
                return new Promise<void>(() => {});
            },
        });
        const pending = readBounded(new Response(body), 4, abort.signal);
        if (!oversized) {
            abort.abort(new Error("consumer stopped"));
        }
        await expect(pending).rejects.toThrow(oversized ? "byte limit" : "consumer stopped");
        expect(cancelled).toBe(true);
        expect(body.locked).toBe(false);
    }
});

test("binary prefetch cancellation releases a pending reader without awaiting an untrusted cancel hook", async () => {
    const abort = new AbortController();
    const body = new ReadableStream<Uint8Array>({ cancel: () => new Promise<void>(() => {}) });
    const pending = prefetchBody(body, abort.signal, 1);
    abort.abort(new Error("before first byte"));
    await expect(pending).rejects.toThrow("before first byte");
    expect(body.locked).toBe(false);
});

test("binary streams release the upstream reader on EOF, overflow, consumer cancellation and inactivity", async () => {
    for (const mode of ["eof", "overflow", "cancel", "inactive", "abort"] as const) {
        let cancelled = false;
        const upstream = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(bytes(mode === "overflow" ? 5 : 1));
                if (mode === "eof") {
                    controller.close();
                }
            },
            cancel() {
                cancelled = true;
                return new Promise<void>(() => {});
            },
        });
        const abort = new AbortController();
        const first = await prefetchBody(upstream, abort.signal, undefined);
        const stream = boundedStream(first, 4, abort, 10, abort.signal);
        if (mode === "cancel") {
            await stream.cancel("downstream stopped");
        } else if (mode === "abort") {
            abort.abort(new Error("revoked"));
            await expect(new Response(stream).arrayBuffer()).rejects.toThrow("revoked");
        } else {
            const pending = new Response(stream).arrayBuffer();
            if (mode === "eof") {
                expect((await pending).byteLength).toBe(1);
            } else {
                await expect(pending).rejects.toThrow(mode === "overflow" ? "gateway limit" : "inactive");
            }
        }
        expect(upstream.locked).toBe(false);
        expect(cancelled).toBe(mode !== "eof");
    }
});
