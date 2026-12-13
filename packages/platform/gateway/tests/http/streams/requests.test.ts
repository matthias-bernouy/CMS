import { expect, test } from "bun:test";
import { readGatewayHttpInput } from "cms-gateway/invocation/http/readHttpInput";
import { readBounded } from "cms-gateway/invocation/http/transport/readBounded";
import { MAX_GATEWAY_JSON_BYTES } from "cms-gateway/invocation/core/snapshotInvocation";

test("gateway JSON request readers release their locks on EOF, parse refusal and stalled cancellation", async () => {
    for (const json of ['{"value":true}', '{"value":false,"value":true}']) {
        const request = new Request("https://cms.test/call", {
            method: "POST",
            body: json,
            headers: { "content-type": "application/json" },
        });
        if (json.includes("false")) {
            await expect(readGatewayHttpInput(request)).rejects.toMatchObject({ code: "invalid_input" });
        } else {
            expect(await readGatewayHttpInput(request)).toEqual({ value: true });
        }
        expect(request.body!.locked).toBe(false);
    }
    const abort = new AbortController();
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
        cancel() {
            cancelled = true;
            return new Promise<void>(() => {});
        },
    });
    const request = new Request("https://cms.test/call", {
        method: "POST",
        body,
        signal: abort.signal,
        headers: { "content-type": "application/json" },
    });
    const reading = readGatewayHttpInput(request);
    abort.abort(new Error("request stopped"));
    await expect(reading).rejects.toMatchObject({ code: "invalid_input" });
    expect(cancelled).toBe(true);
    expect(body.locked).toBe(false);
});

test("shared bounded HTTP readers refuse non-byte chunks instead of bypassing byte accounting", async () => {
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            controller.enqueue("not bytes" as never);
        },
    });
    await expect(readBounded({ body }, 8, new AbortController().signal)).rejects.toThrow("chunks must be bytes");
    expect(body.locked).toBe(false);
});

test("JSON request overflow and media-type refusal cancel and release without awaiting a stalled hook", async () => {
    for (const oversized of [false, true]) {
        let cancelled = false;
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                if (oversized) {
                    controller.enqueue(new Uint8Array(MAX_GATEWAY_JSON_BYTES + 1));
                }
            },
            cancel() {
                cancelled = true;
                return new Promise<void>(() => {});
            },
        });
        const request = new Request("https://cms.test/call", {
            method: "POST",
            body,
            headers: { "content-type": oversized ? "application/json" : "text/plain" },
        });
        await expect(readGatewayHttpInput(request)).rejects.toMatchObject({ code: "invalid_input" });
        expect(cancelled).toBe(true);
        expect(body.locked).toBe(false);
    }
});
