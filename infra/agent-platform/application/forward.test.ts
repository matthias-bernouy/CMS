import { expect, test } from "bun:test";
import { forward } from "./forward";
test("local proxy preserves compressed response bytes through a real HTTP hop", async () => {
    const html = "<!doctype html><html><body><a href='/aelf-long'>AELF</a></body></html>".repeat(100);
    const upstream = Bun.serve({
        port: 0,
        fetch(request) {
            return request.headers.get("accept-encoding") === "identity"
                ? new Response(html, { headers: { "content-type": "text/html" } })
                : new Response(Bun.gzipSync(html), {
                      headers: { "content-type": "text/html", "content-encoding": "gzip" },
                  });
        },
    });
    const proxy = Bun.serve({
        port: 0,
        fetch(request) {
            return forward(request, upstream.url.origin);
        },
    });
    try {
        for (const encoding of ["gzip", "identity"]) {
            const response = await fetch(proxy.url, { headers: { "accept-encoding": encoding } });
            expect(response.status).toBe(200);
            expect(await response.text()).toBe(html);
            expect(response.headers.get("content-encoding")).toBe(encoding === "gzip" ? "gzip" : null);
        }
    } finally {
        await proxy.stop(true);
        await upstream.stop(true);
    }
});
