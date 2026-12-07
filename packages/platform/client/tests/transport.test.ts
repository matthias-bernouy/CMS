import { expect, test } from "bun:test";
import { ClientHttp } from "../src/core/http";
import { UlviaClient } from "@bernouy/ulvia-client";

const pat = (letter: string) => `pat_${letter.repeat(43)}`;
test("credentials are resolved for each request and redirects cannot send them to another origin", async () => {
    const received: string[] = [];
    let token = pat("a");
    const client = new UlviaClient({
        origin: "https://site.test",
        token: () => token,
        fetch: async (_url, init) => {
            received.push(new Headers(init?.headers).get("authorization")!);
            expect(init).toMatchObject({ redirect: "error", credentials: "omit" });
            return Response.json({ items: [], nextCursor: null });
        },
    });
    await client.discover();
    token = pat("b");
    await client.contracts();
    expect(received).toEqual([`Bearer ${pat("a")}`, `Bearer ${pat("b")}`]);
    let destinationCalls = 0;
    const destination = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch() {
            destinationCalls++;
            return Response.json({ items: [] });
        },
    });
    const source = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch: () => new Response(null, { status: 302, headers: { location: destination.url.href } }),
    });
    try {
        const redirected = new UlviaClient({ origin: source.url.origin, token: () => token });
        await expect(redirected.discover()).rejects.toThrow();
        expect(destinationCalls).toBe(0);
    } finally {
        source.stop(true);
        destination.stop(true);
    }
});

test("request deadline and caller cancellation abort the actual fetch without retry", async () => {
    let attempts = 0;
    const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch: () => {
            attempts++;
            return new Promise<Response>(() => {});
        },
    });
    try {
        const client = new UlviaClient({ origin: server.url.origin, token: () => pat("a"), timeoutMs: 25 });
        await expect(client.discover()).rejects.toThrow();
        expect(attempts).toBe(1);
        const cancelled = new AbortController();
        cancelled.abort();
        const http = new ClientHttp({ origin: server.url.origin, token: () => pat("a") });
        await expect(http.request("/", { signal: cancelled.signal })).rejects.toThrow();
        expect(attempts).toBe(1);
    } finally {
        server.stop(true);
    }
});

test("invalid origins and resource limits fail before resolving a credential", () => {
    let credentials = 0;
    for (const origin of [
        "http://remote.test",
        "https://pat@site.test",
        "https://site.test/path",
        "https://site.test/?token=pat",
    ]) {
        expect(
            () =>
                new UlviaClient({
                    origin,
                    token: () => {
                        credentials++;
                        return pat("a");
                    },
                }),
        ).toThrow();
    }
    expect(
        () =>
            new UlviaClient({ origin: "https://site.test", token: () => pat("a"), maxResponseBytes: 32 * 1024 * 1024 }),
    ).toThrow();
    expect(credentials).toBe(0);
});
