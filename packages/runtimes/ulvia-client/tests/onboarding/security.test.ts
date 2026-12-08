import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readConnection, saveConnection } from "../../src/config";
import { fixture, previous, token } from "./fixture";

test("browser credentials stay in a private profile, with one same-site catalogue validation and no token echo", async () => {
    const calls: { url: string; auth: string | null }[] = [];
    const f = await fixture({
        fetch: async (url, init) => {
            calls.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
            return Response.json({ items: [], nextCursor: null, catalogueDigest: "sha256:test" });
        },
    });
    try {
        const page = await fetch(f.url);
        expect(page.headers.get("cache-control")).toBe("no-store");
        expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
        expect(await page.text()).not.toContain(token);
        const response = await f.submit();
        expect(response.status).toBe(200);
        expect(await response.text()).not.toContain(token);
        expect(await f.completion).toEqual({ connected: true, origin: "https://site.test" });
        expect((await readConnection(f.directory)).token).toBe(token);
        expect(calls).toEqual([
            {
                url: "https://site.test/.cms/client/capabilities?limit=1",
                auth: `Bearer ${token}`,
            },
        ]);
        await expect(fetch(f.url)).rejects.toThrow();
    } finally {
        await f.cleanup();
    }
});

test("foreign origins, rebinding hosts, missing session, duplicate fields and oversized inputs cannot replace credentials", async () => {
    let calls = 0;
    const f = await fixture({
        fetch: async () => {
            calls += 1;
            return Response.json({});
        },
    });
    try {
        await saveConnection(f.directory, "https://previous.test", previous);
        const snapshot = await readFile(join(f.directory, "connection.json"), "utf8");
        for (const init of [
            { headers: { origin: "https://evil.test" } },
            { headers: {} },
            { headers: { origin: f.target.origin, host: "evil.test" } },
            { headers: { origin: f.target.origin, "sec-fetch-site": "cross-site" } },
        ]) {
            expect((await f.submit({}, init)).status).toBe(403);
        }
        expect((await fetch(f.url, { headers: { host: "evil.test" } })).status).toBe(403);
        expect((await fetch(f.target.origin + "/wrong")).status).toBe(403);
        expect((await f.submit({ session: "wrong" })).status).toBe(400);
        expect((await f.submit({ origin: "https://evil.test" })).status).toBe(400);
        expect(
            (
                await f.submit(
                    {},
                    { body: `session=${f.target.pathname.slice(1)}&mode=token&token=${token}&token=${previous}` },
                )
            ).status,
        ).toBe(400);
        expect(
            (
                await f.submit(
                    {},
                    {
                        body: "x".repeat(1025),
                        headers: { origin: f.target.origin, "content-type": "application/x-www-form-urlencoded" },
                    },
                )
            ).status,
        ).toBe(400);
        expect(calls).toBe(0);
        expect(await readFile(join(f.directory, "connection.json"), "utf8")).toBe(snapshot);
    } finally {
        await f.cleanup();
    }
});

test("refused authentication never echoes server-controlled secrets, and preserves the previous site's connection", async () => {
    const f = await fixture({ fetch: async () => Response.json({ error: { code: token } }, { status: 401 }) });
    try {
        await saveConnection(f.directory, "https://previous.test", previous);
        const snapshot = await readFile(join(f.directory, "connection.json"), "utf8");
        const response = await f.submit();
        const body = await response.text();
        expect(response.status).toBe(400);
        expect(body).toContain("This token was refused");
        expect(body).not.toContain(token);
        expect(body).not.toContain(previous);
        expect(await readFile(join(f.directory, "connection.json"), "utf8")).toBe(snapshot);
        expect((await f.submit({}, {}, true)).status).toBe(200);
        expect(await f.completion).toMatchObject({ connected: false, reason: "cancelled" });
    } finally {
        await f.cleanup();
    }
});
