import { expect, test } from "bun:test";
import { executionFixture } from "./fixture";

test("native domain adapters cannot introduce arbitrary browser headers or malformed outcomes", async () => {
    const f = await executionFixture();
    for (const patch of [
        { output: "not-boolean" },
        { status: Number.NaN },
        { responseHeaders: { "set-cookie": "forged=value" } },
        { responseHeaders: { etag: "x".repeat(4097) } },
        { responseEffect: { type: "session", operation: "clear" } },
        { stream: "not-a-stream" },
    ]) {
        f.hooks.send = async (value) => {
            await value.authorizeDispatch();
            value.onDispatch();
            return { output: true, ...patch } as never;
        };
        await expect(f.gateway().invoke(f.invocation)).rejects.toHaveProperty("code", "invalid_source_response");
    }
});

test("authority lost while a binary query is in flight cancels the withheld result", async () => {
    const f = await executionFixture({ output: { type: "binary", maxBytes: 4 } });
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            controller.enqueue(new Uint8Array(1));
        },
        cancel() {
            cancelled = true;
            return new Promise<void>(() => {});
        },
    });
    f.hooks.send = async (value) => {
        await value.authorizeDispatch();
        value.onDispatch();
        f.hooks.allow = false;
        return { stream: body, contentType: "application/octet-stream" };
    };
    await expect(f.gateway().invoke(f.invocation)).rejects.toHaveProperty("code", "not_authorized");
    expect(cancelled).toBe(true);
    expect(body.locked).toBe(false);
});

test("native domain binary streams release upstream locks on EOF, cancellation, invalid chunks and overflow", async () => {
    for (const mode of ["eof", "cancel", "chunk", "overflow"] as const) {
        const f = await executionFixture({ output: { type: "binary", maxBytes: 4 } });
        let cancelled = false;
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(
                    mode === "chunk" ? ("invalid" as never) : new Uint8Array(mode === "overflow" ? 5 : 1),
                );
                if (mode === "eof") {
                    controller.close();
                }
            },
            cancel() {
                cancelled = true;
                return new Promise<void>(() => {});
            },
        });
        f.hooks.send = async (value) => {
            await value.authorizeDispatch();
            value.onDispatch();
            return { stream: body, contentType: "application/octet-stream" };
        };
        const result = await f.gateway().invoke(f.invocation);
        if (result.kind !== "binary") {
            throw new Error("Expected a binary response");
        }
        if (mode === "cancel") {
            await result.stream.cancel("consumer stopped");
        } else if (mode === "eof") {
            expect((await new Response(result.stream).arrayBuffer()).byteLength).toBe(1);
        } else {
            await expect(new Response(result.stream).arrayBuffer()).rejects.toThrow(
                mode === "overflow" ? "limit" : "non-byte",
            );
        }
        expect(body.locked).toBe(false);
        expect(cancelled).toBe(mode !== "eof");
    }
});
