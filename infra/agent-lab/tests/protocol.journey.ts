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
    await page.locator("#prompt").fill("Tu peux refaire le site court-side.fr ?");
    await page.getByRole("button", { name: "Send message", exact: false }).click();
    let conversation: Conversation | undefined;
    for (let attempt = 0; attempt < 210; attempt++) {
        const state = await page.evaluate(async () => await (await fetch("/.cms/agent-lab/api/state")).json());
        conversation = state.conversations.at(-1);
        if (
            conversation?.messages[0]?.text === "Tu peux refaire le site court-side.fr ?" &&
            conversation.runs.at(-1)?.state !== "running"
        ) {
            break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    const run = conversation?.runs.at(-1);
    expect(run?.state).toBe("blocked");
    expect(run?.checkpoint?.result?.outcome).toBe("blocked");
    expect(run?.events.some((event) => event.type === "sdk.discovery")).toBe(true);
    expect(run?.events.some((event) => event.type === "task.review" && JSON.parse(event.text).accepted)).toBe(true);
    expect(run?.events.some((event) => event.type === "progress")).toBe(true);
    const commands = run?.events.filter(
        (event) => event.type === "capability.request" && JSON.parse(event.text).effect === "command",
    );
    expect(commands).toHaveLength(0);
    expect(conversation!.messages.at(-1)?.text).toMatch(/navigat|browser|ouvrir|outil|accès|capacit|consulter/i);
    expect(conversation!.messages.at(-1)?.text).not.toMatch(/je vais d’abord examiner|quel (projet|dossier)/i);
    expect(errors).toEqual([]);
    await page.reload();
    await page.locator("#application:not([hidden])").waitFor();
    await page.screenshot({ path: join(root, "validation/protocol.png"), fullPage: true });
    await Bun.write(
        join(root, "validation/protocol-journey.json"),
        JSON.stringify(
            {
                passed: true,
                conversationId: conversation!.id,
                runId: run!.id,
                state: run!.state,
                steps: run!.steps,
                usage: run!.usage,
                answer: conversation!.messages.at(-1)?.text,
                events: run!.events.map((event) => ({ type: event.type, text: event.text })),
                errors,
            },
            null,
            2,
        ),
    );
    console.log(
        "PASS: one user request triggers real discovery, honest blocked outcome and independent review without a user nudge",
    );
} finally {
    await browser.close();
}
