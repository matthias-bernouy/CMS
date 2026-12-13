import { expect, test } from "bun:test";
import { sourceClientFixture, RESPONSE_ID } from "./fixture";

async function binaryFixture() {
    const base = await sourceClientFixture();
    return sourceClientFixture({
        capabilities: [
            {
                ...base.capability,
                output: { type: "binary", maxBytes: 16 },
                errors: [{ code: "MISSING", retryable: false }],
                bindings: [
                    {
                        ...base.capability.bindings[0]!,
                        response: {
                            successStatuses: [200],
                            contentTypes: ["application/octet-stream"],
                            errorStatuses: { MISSING: 404 },
                        },
                    },
                ],
            },
        ],
    });
}
test("native binary responses retain bounded streaming, EOF release and HEAD metadata", async () => {
    const f = await binaryFixture();
    for (const head of [false, true]) {
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new Uint8Array([1, 2, 3]));
                controller.close();
            },
        });
        const client = await f.create({
            sendPinned: async (request) => {
                expect(request.method).toBe(head ? "HEAD" : "GET");
                return new Response(head ? null : body, {
                    headers: {
                        "x-ulvia-request-id": RESPONSE_ID,
                        "content-type": "application/octet-stream",
                        "content-length": "3",
                    },
                });
            },
        });
        const result = await client.invoke(f.capability.id, {}, { authority: "source", metadataOnly: head });
        expect(result).toMatchObject({ kind: "binary", contentLength: 3 });
        if (result.kind !== "binary") {
            throw new Error("Expected a binary response");
        }
        expect([...new Uint8Array(await new Response(result.stream).arrayBuffer())]).toEqual(head ? [] : [1, 2, 3]);
        expect(body.locked).toBe(false);
    }
});

test("native HEAD Gateway failures remain distinct from declared errors", async () => {
    const f = await binaryFixture();
    for (const code of ["MISSING", "not_authorized"]) {
        const client = await f.create({
            sendPinned: async () =>
                new Response(null, {
                    status: 404,
                    headers: {
                        "x-ulvia-error-code": code,
                        "x-ulvia-request-id": RESPONSE_ID,
                    },
                }),
        });
        await expect(
            client.invoke(f.capability.id, {}, { authority: "source", metadataOnly: true }),
        ).rejects.toMatchObject({
            kind: code === "MISSING" ? "declared" : "gateway",
            code,
            requestId: RESPONSE_ID,
        });
    }
});

test("native response cancellation releases the borrowed body even when its cancellation promise stalls", async () => {
    const f = await binaryFixture();
    let cancelled = 0;
    const body = new ReadableStream<Uint8Array>({
        start(controller) {
            controller.enqueue(new Uint8Array([1]));
        },
        cancel() {
            cancelled++;
            return new Promise(() => {});
        },
    });
    const client = await f.create({
        sendPinned: async () =>
            new Response(body, {
                headers: {
                    "x-ulvia-request-id": RESPONSE_ID,
                    "content-type": "application/octet-stream",
                },
            }),
    });
    const result = await client.invoke(f.capability.id, {}, { authority: "source" });
    if (result.kind !== "binary") {
        throw new Error("Expected binary stream");
    }
    await result.stream.cancel();
    expect(body.locked).toBe(false);
    expect(cancelled).toBe(1);
});

test("invalid binary lengths refuse before credentials; dispatch failures cancel valid unclaimed uploads", async () => {
    const base = await sourceClientFixture();
    const f = await sourceClientFixture({
        capabilities: [
            {
                ...base.capability,
                behavior: { effect: "command", execution: "sync", idempotency: "natural", sensitive: false },
                input: { type: "object", properties: { bytes: { type: "binary", maxBytes: 16 } }, required: ["bytes"] },
                bindings: [
                    { ...base.capability.bindings[0]!, method: "POST", input: { body: { binaryProperty: "bytes" } } },
                ],
            },
        ],
    });
    const client = await f.create({ resolveAddresses: async () => [] });
    for (const contentLength of [-1, 17, 1.5]) {
        await expect(
            client.invoke(
                f.capability.id,
                {},
                {
                    authority: "source",
                    binaryBody: {
                        stream: new ReadableStream(),
                        contentLength,
                    },
                },
            ),
        ).rejects.toThrow();
    }
    expect(f.calls.read).toBe(0);
    let cancelled = 0;
    const body = new ReadableStream<Uint8Array>({
        cancel() {
            cancelled++;
            return new Promise(() => {});
        },
    });
    await expect(
        client.invoke(
            f.capability.id,
            {},
            {
                authority: "source",
                binaryBody: {
                    stream: body,
                    contentLength: 3,
                    contentType: "application/octet-stream",
                },
            },
        ),
    ).rejects.toThrow();
    expect(body.locked).toBe(false);
    expect(cancelled).toBe(1);
});
