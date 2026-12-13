import { chromium } from "playwright";
import { expect } from "bun:test";
import { resolve, join } from "node:path";
import type { LabConfig, Conversation } from "../backend/types";
const root = resolve(import.meta.dir, "../../../artifacts/agent-lab");
const config = (await Bun.file(join(root, "config.json")).json()) as LabConfig;
const credentials = await Bun.file(join(root, "administrator.json")).json();
const browser = await chromium.launch({ headless: true, chromiumSandbox: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
const page = await context.newPage();
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
    await page.goto(`${config.origin}/.cms/agent-lab`);
    await page.locator("#email").fill(credentials.email);
    await page.locator("#password").fill(credentials.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.locator("#application:not([hidden])").waitFor();
    await page.locator("#new").click();
    expect(await page.locator("#mode").inputValue()).toBe("instance");
    expect(await page.locator("#draft-controls").isVisible()).toBe(false);
    if (!Bun.argv.includes("--reuse-success")) {
        await page
            .locator("#prompt")
            .fill(
                "Sur cette instance CMS, découvre avec le SDK les capacités pour créer et lister des pages, consulte leurs signatures puis liste une page avec son identifiant et son titre. Aucune modification ni publication. Ne crée rien.",
            );
        await page.getByRole("button", { name: "Send message", exact: false }).click();
    }
    let conversation: Conversation | undefined;
    for (let attempt = 0; attempt < 180; attempt++) {
        const conversations = (await page.evaluate(async () => {
            const response = await fetch("/.cms/agent-lab/api/state");
            if (!response.ok) {
                throw new Error("State request failed");
            }
            return (await response.json()).conversations;
        })) as Conversation[];
        conversation = conversations.at(-1);
        if (
            conversation?.scope &&
            "mode" in conversation.scope &&
            conversation.runs.length &&
            conversation.runs.at(-1)?.state !== "running"
        ) {
            break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    expect(conversation?.scope).toEqual({ mode: "instance" });
    expect(conversation?.runs.at(-1)?.state).toBe("succeeded");
    const run = conversation!.runs.at(-1)!;
    expect(run.events.some((event) => event.type === "sdk.discovery" && event.text.includes('"method":"search"'))).toBe(
        true,
    );
    const requests = run.events
        .filter((event) => event.type === "capability.request")
        .map((event) => JSON.parse(event.text));
    expect(requests.some((event) => event.capabilityId === "pages.list")).toBe(true);
    expect(requests.every((event) => event.effect === "query")).toBe(true);
    await page.reload();
    await page.locator("#application:not([hidden])").waitFor();
    expect(await page.locator("#mode").inputValue()).toBe("instance");
    await page.screenshot({ path: join(root, "validation/discovery.png"), fullPage: true });
    const anonymous = await browser.newContext();
    expect((await anonymous.request.get(`${config.origin}/.cms/agent-lab/api/state`)).status()).toBe(401);
    await anonymous.close();
    expect(
        (
            await context.request.post(`${config.origin}/.cms/agent-lab/api/conversations`, {
                headers: { origin: "https://foreign.example" },
                data: { scope: { mode: "instance" } },
            })
        ).status(),
    ).toBe(403);
    expect(
        (
            await context.request.post(`${config.origin}/.cms/agent-lab/api/conversations`, {
                headers: { origin: config.origin },
                data: { scope: { mode: "instance", origin: "https://foreign.example" } },
            })
        ).status(),
    ).toBe(422);
    const foreignHost = await context.request.get(`${config.origin}/.cms/agent-lab/api/state`, {
        headers: { host: "foreign.localhost:18500" },
    });
    expect(foreignHost.status()).toBe(403);
    expect(errors).toEqual([]);
    await Bun.write(
        join(root, "validation/discovery-journey.json"),
        JSON.stringify(
            {
                passed: true,
                conversationId: conversation!.id,
                runId: run.id,
                steps: run.steps,
                usage: run.usage,
                requests,
                response: conversation!.messages.at(-1)?.text,
                errors,
                anonymousRefused: true,
                foreignOriginRefused: true,
                scopeOriginOverrideRefused: true,
                foreignHostRefused: true,
            },
            null,
            2,
        ),
    );
    console.log(
        "PASS: default instance conversation, real SDK discovery, live model, pages.list, no commands and access refusals",
    );
} finally {
    await browser.close();
}
