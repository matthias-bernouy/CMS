import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { fixture, token } from "./fixture";
import { readConnection } from "../../src/config";

test("a real browser connects through the password form without JavaScript, and clears refused tokens", async () => {
    let calls = 0;
    const f = await fixture({
        fetch: async (_input, init) => {
            calls += 1;
            const valid = new Headers(init?.headers).get("authorization") === `Bearer ${token}`;
            return Response.json(valid ? { items: [], nextCursor: null } : { error: { code: "refused" } }, {
                status: valid ? 200 : 401,
            });
        },
    });
    const browser = await chromium.launch({ headless: true });
    try {
        const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
        const page = await context.newPage();
        await page.goto(f.url);
        expect(await page.getByRole("heading", { name: "Connect to Ulvia" }).isVisible()).toBe(true);
        expect(await page.getByLabel("Personal access token").getAttribute("type")).toBe("password");
        await page.getByLabel("Personal access token").fill(`pat_${"c".repeat(43)}`);
        await page.getByRole("button", { name: "Connect", exact: true }).click();
        expect(await page.getByRole("status").innerText()).toContain("This token was refused");
        expect(await page.getByLabel("Personal access token").inputValue()).toBe("");
        await page.getByLabel("Personal access token").fill(token);
        await page.getByRole("button", { name: "Connect", exact: true }).click();
        expect(await page.getByRole("heading", { name: "You're all set" }).isVisible()).toBe(true);
        expect(await page.content()).not.toContain(token);
        expect(await f.completion).toEqual({ connected: true, origin: "https://site.test" });
        expect((await readConnection(f.directory)).token).toBe(token);
        expect(calls).toBe(2);
        await context.close();
    } finally {
        await browser.close();
        await f.cleanup();
    }
}, 30_000);
