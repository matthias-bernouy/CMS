import { expect, test } from "bun:test";
import { SourceHttpTransport } from "@bernouy/cms-gateway/source/http";
import { sourceFixture } from "../../../../sources/tests/fixture";
import { sourceHttpFixture, NOW } from "./fixture";

test("native uploads enforce admitted input metadata before network IO and cancel on broker refusal", async () => {
    const source = await sourceFixture();
    const base = source.capabilities[0]!;
    const f = await sourceHttpFixture({
        capabilities: [
            {
                ...base,
                input: { type: "object", properties: { bytes: { type: "binary", maxBytes: 4 } }, required: ["bytes"] },
                behavior: { effect: "command", execution: "sync", sensitive: false, idempotency: "natural" },
                bindings: [{ ...base.bindings[0]!, method: "POST", input: { body: { binaryProperty: "bytes" } } }],
            },
        ],
    });
    let exchanges = 0;
    const transport = new SourceHttpTransport({
        nowSeconds: () => NOW,
        network: {
            exchange: async (value) => {
                exchanges++;
                expect(value.bodyLimit).toBe(4);
                throw new Error("host broker refused");
            },
        },
    });
    const body = new ReadableStream<Uint8Array>();
    const reader = body.getReader();
    for (const patch of [
        {},
        { binaryBody: { stream: body } },
        { binaryBody: { stream: new ReadableStream<Uint8Array>(), contentLength: 5 } },
        { binaryBody: { stream: new ReadableStream<Uint8Array>(), contentLength: -1 } },
    ]) {
        await expect(transport.send({ ...f.request, ...patch })).rejects.toHaveProperty("code", "invalid_input");
    }
    reader.releaseLock();
    expect(exchanges).toBe(0);
    let cancelled = false;
    const upload = new ReadableStream<Uint8Array>({
        cancel() {
            cancelled = true;
            return new Promise<void>(() => {});
        },
    });
    await expect(transport.send({ ...f.request, binaryBody: { stream: upload } })).rejects.toHaveProperty(
        "code",
        "invalid_source_response",
    );
    expect(exchanges).toBe(1);
    expect(cancelled).toBe(true);
    expect(upload.locked).toBe(false);
});
