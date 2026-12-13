import { expect, test } from "bun:test";
import { asset as rawAsset, AssetReadRefusal } from "./asset.mjs";
const asset = (url: string, request: (url: string, options: RequestInit & { proxy: string }) => Promise<Response>) =>
    rawAsset(url, Object.assign(request, { preconnect: fetch.preconnect }) as typeof fetch);
test("public assets omit credentials, check every redirect and bound type, bytes and response cleanup", async () => {
    const calls: string[] = [];
    const image = Buffer.from([137, 80, 78, 71]);
    const result = await asset(
        "https://example.com/image",
        async (url: string, options: RequestInit & { proxy: string }) => {
            calls.push(url);
            expect(options.credentials).toBe("omit");
            expect(options.redirect).toBe("manual");
            expect(options.proxy).toBe("http://127.0.0.1:3128");
            expect(options.headers).not.toHaveProperty("authorization");
            return calls.length === 1
                ? new Response(null, { status: 302, headers: { location: "/photo.png" } })
                : new Response(image, { headers: { "content-type": "image/png" } });
        },
    );
    expect(Buffer.from(result.base64, "base64")).toEqual(image);
    expect(calls).toEqual(["https://example.com/image", "https://example.com/photo.png"]);
    for (const url of ["http://example.com/i", "https://user:pass@example.com/i", "https://example.com/i#fragment"]) {
        await expect(
            asset(url, () => {
                throw new Error("must not dispatch");
            }),
        ).rejects.toThrow("HTTPS");
    }
    let cancelled = 0;
    const body = () =>
        new ReadableStream({
            pull(controller) {
                controller.enqueue(new Uint8Array(4194305));
            },
            cancel() {
                cancelled++;
            },
        });
    await expect(
        asset("https://example.com/i", async () => new Response(body(), { headers: { "content-type": "text/html" } })),
    ).rejects.toThrow("type");
    await expect(
        asset("https://example.com/i", async () => new Response(body(), { headers: { "content-type": "image/jpeg" } })),
    ).rejects.toThrow("byte");
    expect(cancelled).toBe(2);
    let redirects = 0;
    await expect(
        asset("https://example.com/i", async () => {
            redirects++;
            return new Response(null, { status: 302, headers: { location: "/loop" } });
        }),
    ).rejects.toThrow("redirect");
    expect(redirects).toBe(4);
    await expect(
        asset(
            "https://example.com/i",
            async () => new Response(null, { status: 302, headers: { location: "http://example.com/i" } }),
        ),
    ).rejects.toThrow("HTTPS");
});

test("large original images report SIZE and requested representations have independent source and output limits", async () => {
    const read = (
        size: number,
        normalize?: (
            bytes: Uint8Array,
            contentType: string,
            signal: AbortSignal,
        ) => Promise<{ bytes: Uint8Array; contentType: string }>,
    ) =>
        rawAsset(
            "https://example.com/image.jpg",
            Object.assign(
                async () =>
                    new Response(new Uint8Array(size), {
                        headers: { "content-type": "image/jpeg", "content-length": String(size) },
                    }),
                { preconnect: fetch.preconnect },
            ) as typeof fetch,
            normalize,
        );
    await expect(read(4194305)).rejects.toMatchObject({ code: "SIZE" });
    let decoded = 0;
    const result = await read(6932726, async (bytes, type) => {
        decoded++;
        expect(bytes.length).toBe(6932726);
        expect(type).toBe("image/jpeg");
        return { bytes: new Uint8Array(100), contentType: "image/jpeg" };
    });
    expect(Buffer.from(result.base64, "base64").length).toBe(100);
    expect(decoded).toBe(1);
    await expect(
        read(16777217, async () => {
            throw new Error("must not decode");
        }),
    ).rejects.toMatchObject({ code: "SIZE" });
    await expect(
        read(100, async () => ({ bytes: new Uint8Array(4194305), contentType: "image/jpeg" })),
    ).rejects.toMatchObject({ code: "SIZE" });
    expect(new AssetReadRefusal("DECODE", "safe").code).toBe("DECODE");
});
