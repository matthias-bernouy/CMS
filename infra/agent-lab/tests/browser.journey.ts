import { chromium } from "playwright";
import { expect } from "bun:test";
import { resolve, join } from "node:path";
import { nativeJson, sdk, revokeToken } from "../backend/gateway";
import type { LabConfig } from "../backend/types";

const root = resolve(import.meta.dir, "../../../artifacts/agent-lab");
const config = (await Bun.file(join(root, "config.json")).json()) as LabConfig;
const credentials = await Bun.file(join(root, "administrator.json")).json();
const browser = await chromium.launch({
    headless: true,
    chromiumSandbox: true,
    args: ["--host-resolver-rules=MAP agent.localhost 127.0.0.1"],
});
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
    const api = async (path: string, input?: unknown) =>
        page.evaluate(
            async ({ path, input }) => {
                const response = await fetch(`/.cms/agent-lab/api/${path}`, {
                    method: input === undefined ? "GET" : "POST",
                    headers: input === undefined ? {} : { "content-type": "application/json" },
                    ...(input === undefined ? {} : { body: JSON.stringify(input) }),
                });
                return { status: response.status, body: await response.json() };
            },
            { path, input },
        );
    const initial = await api("state");
    expect(initial.status).toBe(200);
    const cookie = (await context.cookies(config.origin)).map((value) => `${value.name}=${value.value}`).join("; ");
    const token = await nativeJson(config, "/.cms/call/ulvia/cms.access/personal-access-tokens", cookie, "POST", {
        name: "Agent journey independent verification",
        expiresAt: new Date(Date.now() + 900000).toISOString(),
    });
    const client = sdk(config, token.token);
    const neighbours = await client.call<{ items: { id: string }[] }>("ulvia/cms.content", "pages.list", {
        query: "Protected sentinel",
        limit: 10,
    });
    const sentinel = await client.call("ulvia/cms.content", "pages.get", { id: neighbours.items[0]!.id });
    const second = await client.call("ulvia/cms.content", "pages.get", { id: config.pages![1]!.id });
    const target = config.pages![0]!;
    const created = await api("conversations", { scope: { pageId: target.id, fields: ["description"] } });
    expect(created.status).toBe(200);
    const conversationId = created.body.id;
    const before = await api("inspect", { conversationId });
    const description = `Verified agent ${new Date().toISOString()}`;
    const sent = await api("send", {
        conversationId,
        message: `Lis le brouillon puis modifie uniquement sa description en "${description}". Relis le résultat. Préserve absolument son titre, son contenu et sa visibilité. Réponds en français.`,
    });
    expect(sent.status).toBe(202);
    await page.reload();
    let result;
    for (let attempt = 0; attempt < 150; attempt++) {
        const state = await api("state");
        result = state.body.conversations.find((value: { id: string }) => value.id === conversationId);
        if (result?.runs.at(-1)?.state !== "running") {
            break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    expect(result?.runs.at(-1)?.state).toBe("succeeded");
    const after = await api("inspect", { conversationId });
    expect(after.body.description).toBe(description);
    expect(after.body.visible).toBe(false);
    expect(after.body.title).toBe(before.body.title);
    expect(after.body.content).toBe(before.body.content);
    expect(result.runs.at(-1).events.some((event: { type: string }) => event.type === "verification")).toBe(true);
    await page.reload();
    await page.locator("#application:not([hidden])").waitFor();
    await page.locator("#page-result").filter({ hasText: description }).waitFor();
    await page.screenshot({ path: join(root, "validation/conversation.png"), fullPage: true });
    const anonymous = await browser.newContext();
    const denied = await anonymous.request.get(`${config.origin}/.cms/agent-lab/api/state`);
    expect(denied.status()).toBe(401);
    await anonymous.close();
    const foreign = await context.request.post(`${config.origin}/.cms/agent-lab/api/send`, {
        headers: { origin: "https://foreign.example" },
        data: { conversationId, message: "Change this page" },
    });
    expect(foreign.status()).toBe(403);
    const cancelled = await api("send", {
        conversationId,
        message: "Lis simplement le brouillon, sans aucune modification.",
    });
    expect(cancelled.status).toBe(202);
    expect((await api("cancel", { conversationId, runId: cancelled.body.runId })).status).toBe(200);
    let cancelledState;
    for (let attempt = 0; attempt < 30; attempt++) {
        const state = await api("state");
        cancelledState = state.body.conversations
            .find((value: { id: string }) => value.id === conversationId)
            ?.runs.at(-1)?.state;
        if (cancelledState !== "running") {
            break;
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
    }
    expect(cancelledState).toBe("cancelled");
    expect((await api("inspect", { conversationId })).body.revision).toBe(after.body.revision);
    expect(await client.call("ulvia/cms.content", "pages.get", { id: neighbours.items[0]!.id })).toEqual(sentinel);
    expect(await client.call("ulvia/cms.content", "pages.get", { id: config.pages![1]!.id })).toEqual(second);
    await revokeToken(config, cookie, token.metadata.id);
    expect(errors).toEqual([]);
    await Bun.write(
        join(root, "validation/journey.json"),
        JSON.stringify(
            {
                passed: true,
                conversationId,
                runId: sent.body.runId,
                revisionBefore: before.body.revision,
                revisionAfter: after.body.revision,
                description,
                privateAccessRefused: true,
                foreignOriginRefused: true,
                browserReloadPreservedRun: true,
                cancellationVerified: true,
                errors,
            },
            null,
            2,
        ),
    );
    console.log(
        "PASS: real model, isolated JavaScript, authorized CMS edit, independent read-back, browser reload and access refusals",
    );
} finally {
    await browser.close();
}
