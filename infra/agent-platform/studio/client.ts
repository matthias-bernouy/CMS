import { chromium } from "playwright";
import { expect } from "bun:test";
import { join, resolve } from "node:path";
/** Native UI acceptance uses only the explicitly owned local visual fixture. */
export async function studioClient() {
    process.umask(0o077);
    const root = resolve(import.meta.dir, "../../../artifacts/agent-system/visual");
    const configuration = await Bun.file(join(root, "configuration.json")).json();
    if (configuration.origin !== "http://agent-visual.localhost:18800") {
        throw new Error("Isolated visual fixture required");
    }
    const browser = await chromium.launch({
        headless: true,
        chromiumSandbox: true,
        args: [`--host-resolver-rules=MAP ${new URL(configuration.origin).hostname} 127.0.0.1`],
    });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const call = (capability: string, input: unknown, query = true) =>
        page.evaluate(
            async ({ capability, input, query }) => {
                const response = await fetch(`/.cms/call/ulvia/agents/agents/${capability.replaceAll(".", "/")}`, {
                    method: query ? "QUERY" : "POST",
                    headers: {
                        "content-type": "application/json",
                        ...(!query ? { "idempotency-key": crypto.randomUUID() } : {}),
                    },
                    body: JSON.stringify(input),
                });
                const result = await response.json();
                if (!response.ok) {
                    throw new Error(
                        `Agent ${capability} refused (${response.status}): ${JSON.stringify(result).slice(0, 1000)}`,
                    );
                }
                return result;
            },
            { capability, input, query },
        );
    const credentials = await Bun.file(join(root, "administrator.json")).json();
    await page.goto(`${configuration.origin}/.cms/agents`);
    await page.locator("#email").fill(credentials.email);
    await page.locator("#password").fill(credentials.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.locator("#application:not([hidden])").waitFor();
    await page.route("**/agents/runs/create", async (route) => {
        expect(route.request().postDataJSON().grants).toBeUndefined();
        await route.continue();
    });
    const send = async (message: string) => {
        await page.locator("#send:enabled").waitFor({ timeout: 60000 });
        await page.locator("#prompt").fill(message);
        const accepted = page.waitForResponse(
            (response) => response.url().endsWith("/agents/runs/create") && response.request().method() === "POST",
        );
        await page.locator("#send").click();
        expect((await accepted).status()).toBe(200);
        const conversationId = new URL(page.url()).searchParams.get("conversation")!;
        let last = "";
        const deadline = Date.now() + 1250000;
        for (;;) {
            const conversation = await call("conversations.get", { conversationId });
            const run = conversation.runs.at(-1),
                state = `${run.state}:${run.steps}`;
            if (state !== last) {
                console.log(JSON.stringify({ conversationId, state }));
                last = state;
            }
            if (run.state !== "running") {
                await Bun.write(join(root, `studio-run-${run.id}.json`), JSON.stringify(conversation, null, 2));
                expect(run.state, run.error ?? conversation.messages.at(-1)?.text).toBe("succeeded");
                expect(run.usageUncertain).toBe(false);
                await page.waitForFunction(
                    () => document.getElementById("run-state")?.textContent === "Complete",
                    null,
                    { timeout: 15000 },
                );
                return conversation;
            }
            if (Date.now() > deadline) {
                throw new Error("Studio run deadline exceeded");
            }
            await Bun.sleep(2000);
        }
    };
    return { root, browser, context, page, errors, call, send, configuration };
}
