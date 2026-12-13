import { expect, test } from "bun:test";
import { InMemoryCache } from "@bernouy/http-runner";
import { resolveSvgSources } from "../../../src/runtime/content/delivery/inlineSvg";
import { gatewayRoute } from "../../../../../../tests/integration/gateway/fixtures";
const SVG = '<svg viewBox="0 0 24 24"><path d="M0 0"></path></svg>';
test("immutable SVG resolution uses the Provider client and caches a public query once", async () => {
    const route = await gatewayRoute({ binary: true });
    let calls = 0;
    const host = {
        cache: new InMemoryCache(),
        assets: { siteId: "default", store: {} } as never,
        release: async () => route.requestedRelease.admission.release,
        client: {
            invoke: async () => {
                calls += 1;
                return {
                    contentType: "image/svg+xml",
                    stream: new Response(SVG).body!,
                    responseHeaders: { etag: '"v1"', "cache-control": "public, immutable" },
                };
            },
        },
    };
    const source = "/.cms/call/ulvia/catalog/v1/files/check";
    const [a, b] = await Promise.all([resolveSvgSources(host, [source]), resolveSvgSources(host, [source])]);
    expect(new TextDecoder().decode(a.get(source))).toBe(SVG);
    expect(b.get(source)).toEqual(a.get(source));
    expect(calls).toBe(1);
});
test.each([
    ['W/"v1"', "public, immutable", "strong ETag"],
    ['"v1"', "public", "immutable"],
])("rejects an SVG outside its immutable contract", async (etag, cache, issue) => {
    const route = await gatewayRoute({ binary: true });
    const host = {
        cache: new InMemoryCache(),
        assets: { siteId: "default", store: {} } as never,
        release: async () => route.requestedRelease.admission.release,
        client: {
            invoke: async () => ({
                contentType: "image/svg+xml",
                stream: new Response(SVG).body!,
                responseHeaders: { etag, "cache-control": cache },
            }),
        },
    };
    await expect(resolveSvgSources(host, ["/.cms/call/ulvia/catalog/v1/files/check"])).rejects.toThrow(issue);
});

test.each(["headers", "size"])(
    "native SVG %s refusal cancels the stream without waiting for remote cleanup",
    async (failure) => {
        let cancelled = 0;
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new Uint8Array(64 * 1024 + 1));
            },
            cancel() {
                cancelled++;
                return new Promise<void>(() => {});
            },
        });
        const host = {
            cache: new InMemoryCache(),
            assets: { siteId: "default", store: {} } as never,
            readCapability: async () =>
                new Response(body, {
                    headers: {
                        "content-type": "image/svg+xml",
                        etag: failure === "headers" ? 'W/"v1"' : '"v1"',
                        "cache-control": "public, immutable",
                    },
                }),
        };
        await expect(resolveSvgSources(host, ["/.cms/call/example/svg/v1/icon"])).rejects.toThrow(
            failure === "headers" ? "strong ETag" : "byte budget",
        );
        expect(cancelled).toBe(1);
        expect(body.locked).toBe(false);
    },
);
