import { expect, test } from "bun:test";
import { sourceHostFixture } from "./fixture";

test("actual native Content HTTP execution uses the scoped SDK and refuses foreign signed tokens before opening the runtime", async () => {
    const f = await sourceHostFixture();
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: f.handler });
    try {
        const send = async (foreign = false) => {
            const request = f.request(
                "/pages/create",
                "pages.create",
                { path: foreign ? "/foreign" : "/native", title: "Native Source host" },
                foreign,
            );
            return fetch(`http://127.0.0.1:${server.port}${new URL(request.url).pathname}`, {
                method: request.method,
                headers: request.headers,
                body: await request.text(),
            });
        };
        const created = await send();
        expect(created.status).toBe(201);
        expect(await created.json()).toHaveProperty("path", "/native");
        expect(f.hooks.releases).toBe(1);
        const before = { ...f.reads };
        const foreign = await send(true);
        expect(foreign.status).toBe(401);
        await foreign.body?.cancel();
        expect(f.reads).toEqual(before);
        expect(f.hooks.opens).toBe(1);
        const invalid = await f.handler(
            f.request("/pages/create", "pages.create", { path: "invalid", title: "Invalid" }),
        );
        expect(invalid.status).toBe(422);
        await invalid.body?.cancel();
        expect(f.hooks.releases).toBe(2);
    } finally {
        await server.stop(true);
    }
});
