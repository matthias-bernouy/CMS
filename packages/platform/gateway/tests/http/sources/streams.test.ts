import { expect, test } from "bun:test";
import { SourceHttpTransport } from "@bernouy/cms-gateway/source/http";
import type { SourceHttpNetwork } from "@bernouy/cms-gateway/source/http";
import { sourceFixture } from "../../../../sources/tests/fixture";
import { sourceHttpFixture, NOW } from "./fixture";

async function binaryFixture() {
    const source = await sourceFixture();
    const capability = source.capabilities[0]!;
    return sourceHttpFixture({
        capabilities: [
            {
                ...capability,
                output: { type: "binary", maxBytes: 4 },
                bindings: [
                    {
                        ...capability.bindings[0]!,
                        response: { ...capability.bindings[0]!.response, contentTypes: ["application/octet-stream"] },
                    },
                ],
            },
        ],
    });
}
function transport(network: SourceHttpNetwork) {
    return new SourceHttpTransport({
        nowSeconds: () => NOW,
        network,
        firstByteTimeoutMs: 15,
        inactivityTimeoutMs: 15,
        maxResponseBytes: 4,
    });
}

test("native binary responses retain streaming bounds, exact content length and HEAD metadata", async () => {
    const f = await binaryFixture();
    for (const [actual, declared] of [
        [4, 4],
        [3, 4],
        [4, 3],
        [5, undefined],
    ] as const) {
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new Uint8Array(actual));
                controller.close();
            },
        });
        const result = await transport({
            exchange: async () =>
                new Response(body, {
                    headers: {
                        "content-type": "application/octet-stream",
                        ...(declared === undefined ? {} : { "content-length": String(declared) }),
                    },
                }),
        }).send(f.request);
        expect(result.kind).toBe("binary");
        if (result.kind !== "binary") {
            throw new Error("Expected a binary response");
        }
        const pending = new Response(result.stream).arrayBuffer();
        if (actual === declared) {
            expect((await pending).byteLength).toBe(4);
        } else {
            await expect(pending).rejects.toThrow(actual > 4 ? "gateway limit" : "content length");
        }
        expect(body.locked).toBe(false);
    }
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
        cancel() {
            cancelled = true;
        },
    });
    const result = await transport({
        exchange: async (value) => {
            expect(value.method).toBe("HEAD");
            return new Response(body, {
                headers: { "content-type": "application/octet-stream", "content-length": "4" },
            });
        },
    }).send({ ...f.request, metadataOnly: true });
    expect(result.kind).toBe("binary");
    if (result.kind !== "binary") {
        throw new Error("Expected a binary response");
    }
    expect((await new Response(result.stream).arrayBuffer()).byteLength).toBe(0);
    expect(result.contentLength).toBe(4);
    expect(cancelled).toBe(true);
    expect(body.locked).toBe(false);
});

test("native transport bounds JSON and cancels late responses from a network that ignores abort", async () => {
    const f = await sourceHttpFixture();
    const oversized = new Response("false");
    await expect(transport({ exchange: async () => oversized }).send(f.request)).rejects.toHaveProperty(
        "code",
        "invalid_source_response",
    );
    expect(oversized.body!.locked).toBe(false);
    let release!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => {
        release = resolve;
    });
    await expect(transport({ exchange: () => response }).send(f.request)).rejects.toHaveProperty(
        "name",
        "TimeoutError",
    );
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
        cancel() {
            cancelled = true;
            return new Promise<void>(() => {});
        },
    });
    release(new Response(body));
    await Bun.sleep(0);
    expect(cancelled).toBe(true);
    expect(body.locked).toBe(false);
});
