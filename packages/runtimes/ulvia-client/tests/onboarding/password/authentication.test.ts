import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readConnection, saveConnection } from "../../../src/config";
import { fixture, previous, token } from "../fixture";
import { passwordSite, email, password, sessionCookie } from "./site";

test("password sign-in closes its session and saves only a validated dedicated PAT with thirty-day expiry", async () => {
    const site = passwordSite(),
        start = Date.now();
    const f = await fixture({ fetch: site.fetch });
    try {
        const response = await f.submit({ mode: "password", email, password });
        expect(response.status).toBe(200);
        const html = await response.text();
        expect(await f.completion).toEqual({ connected: true, origin: "https://site.test" });
        expect((await readConnection(f.directory)).token).toBe(token);
        const stored = await readFile(join(f.directory, "connection.json"), "utf8");
        for (const secret of [email, password, sessionCookie]) {
            expect(stored).not.toContain(secret);
            expect(html).not.toContain(secret);
        }
        expect(html).not.toContain(token);
        expect(site.calls.map((x) => x.path.split("/").at(-1))).toEqual([
            "login-password",
            "personal-access-tokens",
            "logout",
            "capabilities",
        ]);
        expect(site.calls[0]!.body).toEqual({ email, password });
        expect(site.calls[1]!.headers.get("cookie")).toBe(sessionCookie);
        expect(site.calls[2]!.headers.get("cookie")).toBe(sessionCookie);
        expect(site.calls[3]!.headers.get("cookie")).toBeNull();
        expect(site.calls[3]!.headers.get("authorization")).toBe(`Bearer ${token}`);
        const expires = Date.parse(site.calls[1]!.body.expiresAt as string);
        expect(expires - start).toBeGreaterThanOrEqual(30 * 24 * 3600000);
        expect(expires - Date.now()).toBeLessThanOrEqual(30 * 24 * 3600000);
    } finally {
        await f.cleanup();
    }
});

test.each(["credentials", "administrator", "creation"])(
    "refused %s preserves the prior profile without echoing secrets",
    async (reason) => {
        const site = passwordSite({
            administrator: reason !== "administrator",
            refused:
                reason === "credentials"
                    ? "/login-password"
                    : reason === "creation"
                      ? "/personal-access-tokens"
                      : undefined,
        });
        const f = await fixture({ fetch: site.fetch });
        try {
            await saveConnection(f.directory, "https://previous.test", previous);
            const before = await readFile(join(f.directory, "connection.json"), "utf8");
            const response = await f.submit({ mode: "password", email, password });
            expect(response.status).toBe(400);
            const html = await response.text();
            for (const secret of [email, password, token, sessionCookie]) {
                expect(html).not.toContain(secret);
            }
            expect(await readFile(join(f.directory, "connection.json"), "utf8")).toBe(before);
            expect(site.calls.at(-1)!.path).toEndWith(reason === "credentials" ? "/login-password" : "/logout");
            if (reason !== "creation") {
                expect(site.calls.some((x) => x.path.endsWith("/personal-access-tokens"))).toBe(false);
            }
        } finally {
            await f.cleanup();
        }
    },
);

test("foreign origins, mixed modes, duplicate passwords and oversized bodies cannot authenticate", async () => {
    const site = passwordSite(),
        f = await fixture({ fetch: site.fetch });
    try {
        expect(
            (await f.submit({ mode: "password", email, password }, { headers: { origin: "https://foreign.test" } }))
                .status,
        ).toBe(403);
        expect((await f.submit({ mode: "password", email, password, token })).status).toBe(400);
        const body = new URLSearchParams({ mode: "password", session: f.target.pathname.slice(1), email, password });
        body.append("password", password);
        expect((await f.submit({}, { body })).status).toBe(400);
        expect((await f.submit({ mode: "password", email, password: "x".repeat(4097) })).status).toBe(400);
        expect(
            (
                await f.submit(
                    {},
                    {
                        body: "x".repeat(65537),
                        headers: { origin: f.target.origin, "content-type": "application/x-www-form-urlencoded" },
                    },
                )
            ).status,
        ).toBe(400);
        expect(site.calls).toHaveLength(0);
    } finally {
        await f.cleanup();
    }
});
