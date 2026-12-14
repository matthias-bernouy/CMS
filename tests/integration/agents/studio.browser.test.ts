import { chromium } from "playwright";
import { test, expect } from "bun:test";
import { resolve } from "node:path";
const native = process.env.ULVIA_RUN_AGENT_STUDIO_BROWSER === "1" ? test : test.skip;
native(
    "Studio isolates drafts, escapes archives and submits once after delayed navigation",
    async () => {
        const root = resolve(import.meta.dir, "../../../packages/surfaces/cms-edge/src/http/agents") + "/";
        const first = crypto.randomUUID(),
            second = crypto.randomUUID(),
            runId = crypto.randomUUID();
        const prompt = "Inspect this instance without modifying it.";
        const items = [
                { id: first, title: "First" },
                { id: second, title: "Second" },
            ],
            writes: unknown[] = [],
            errors: string[] = [];
        const hold = Promise.withResolvers<void>();
        const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
        try {
            const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
            page.on("pageerror", (error) => errors.push(error.message));
            page.setDefaultTimeout(5000);
            await page.route("**/*", async (route) => {
                const req = route.request(),
                    url = new URL(req.url()),
                    path = url.pathname;
                const json = (value: unknown) => route.fulfill({ json: value });
                if (url.origin !== "http://localhost") {
                    return route.abort();
                }
                if (path.startsWith("/.cms/agents")) {
                    const name = path === "/.cms/agents" ? "document.html" : path.split("/").pop()!;
                    const file = (await Bun.file(root + name).exists()) ? root + name : root + "presentation/" + name;
                    return route.fulfill({ path: file });
                }
                if (path.endsWith("client/capabilities")) {
                    return json({
                        items: [
                            "conversations.list",
                            "conversations.archive",
                            "events.archived",
                            "runs.start",
                            "workspaces.get",
                        ].map((id) => ({ contractId: "ulvia/agents", id })),
                    });
                }
                const body = req.postDataJSON();
                if (path.endsWith("/conversations/list")) {
                    return json({ items, nextCursor: null });
                }
                if (path.endsWith("/conversations/inspect")) {
                    if (body.conversationId === second) {
                        await hold.promise;
                    }
                    return json({
                        ...items.find((i) => i.id === body.conversationId),
                        revision: 5,
                        runs: [],
                        messages: [],
                    });
                }
                if (path.endsWith("/conversations/archive")) {
                    return json({
                        window: {
                            revision: 3,
                            messages: [{ role: "user", text: "<strong>Archived</strong>" }],
                            runs: [{ id: runId, state: "succeeded" }],
                            updatedAt: new Date(),
                        },
                        nextCursor: null,
                    });
                }
                if (path.endsWith("/events/archived")) {
                    expect(body.windowRevision).toBe(3);
                    expect(body.runId).toBe(runId);
                    return json({ items: [{ sequence: 1, type: "capture", text: "Evidence" }], nextCursor: null });
                }
                if (path.endsWith("/workspaces/get")) {
                    if (writes.length) {
                        return route.fulfill({ status: 503, json: { error: { message: "Workspace offline" } } });
                    }
                    return json({ available: true, workspace: null, operation: null, conversationRevision: 5 });
                }
                if (path.endsWith("/runs/start")) {
                    writes.push(body);
                    return json({});
                }
                errors.push(path);
                return route.abort();
            });
            await page.goto("http://localhost/.cms/agents?conversation=" + first);
            await page.click("#archives");
            await page.click("#archive-events");
            await page.getByText(/1 · capture/).waitFor();
            expect(await page.locator("#archive-messages strong").count()).toBe(0);
            await page.click("#archive-close");
            await page.fill("#prompt", prompt);
            await page.locator("#conversations button").filter({ hasText: "Second" }).click();
            expect(await page.inputValue("#prompt")).toBe("");
            expect(await page.isDisabled("#send")).toBe(true);
            hold.resolve();
            await page.locator("#conversation-title").filter({ hasText: "Second" }).waitFor();
            await page.locator("#conversations button").filter({ hasText: "First" }).click();
            await page.locator("#conversation-title").filter({ hasText: "First" }).waitFor();
            expect(await page.inputValue("#prompt")).toBe(prompt);
            await page.click("#send");
            await page.getByText("Workspace offline", { exact: true }).waitFor();
            await page.waitForSelector("#send:enabled");
            expect(await page.textContent("#conversation-title")).toBe("First");
            expect(writes).toEqual([{ conversationId: first, expectedRevision: 5, message: prompt }]);
            expect(errors).toEqual([]);
        } finally {
            await browser.close();
        }
    },
    30000,
);
