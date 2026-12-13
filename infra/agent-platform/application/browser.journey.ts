import { chromium } from "playwright";
import { expect } from "bun:test";
import { resolve, join } from "node:path";
const root = process.env.ULVIA_APPLICATION_DIRECTORY ?? resolve(import.meta.dir, "../../../artifacts/agent-system");
const config = await Bun.file(join(root, "configuration.json")).json();
const credentials = await Bun.file(join(root, "administrator.json")).json();
const browser = await chromium.launch({
    headless: true,
    chromiumSandbox: true,
    args: [`--host-resolver-rules=MAP ${new URL(config.origin).hostname} 127.0.0.1`],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
const page = await context.newPage();
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
    await page.goto(`${config.origin}/.cms/agents`);
    await page.locator("#email").fill(credentials.email);
    await page.locator("#password").fill(credentials.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.locator("#application:not([hidden])").waitFor();
    const call = (contract: string, capability: string, input: unknown, query = false) =>
        page.evaluate(
            async ({ contract, capability, input, query }) => {
                const path =
                    contract === "ulvia/agents"
                        ? `agents/${capability.replaceAll(".", "/")}`
                        : capability.replace(".", "/");
                const response = await fetch(`/.cms/call/${contract}/${path}`, {
                    method: query ? "QUERY" : "POST",
                    headers: {
                        "content-type": "application/json",
                        ...(!query && contract === "ulvia/agents" ? { "idempotency-key": crypto.randomUUID() } : {}),
                    },
                    body: JSON.stringify(input),
                });
                if (!response.ok) {
                    throw new Error(
                        `Independent CMS call ${capability} refused: ${response.status} ${JSON.stringify(await response.json())}`,
                    );
                }
                return response.json();
            },
            { contract, capability, input, query },
        );
    const target = await call("ulvia/cms.content", "pages.create", {
        path: `/agent-check-${crypto.randomUUID()}`,
        title: "Agent verification draft",
    });
    const sentinel = await call("ulvia/cms.content", "pages.create", {
        path: `/sentinel-${crypto.randomUUID()}`,
        title: "Protected sentinel",
    });
    const before = await call("ulvia/cms.content", "pages.get", { id: target.id }, true);
    const description = `Native verified agent ${new Date().toISOString()}`;
    await page
        .locator("#prompt")
        .fill(
            `Dans cette instance CMS, modifie uniquement la description du brouillon ${target.id} en "${description}". Relis le résultat. Préserve titre, contenu, visibilité et toutes les autres pages. Ne publie rien.`,
        );
    await page.locator("#send").click();
    await page.waitForURL(/conversation=/);
    await page.locator("#cancel:not([hidden])").waitFor();
    const id = new URL(page.url()).searchParams.get("conversation")!;
    await page.reload();
    await page.locator("#application:not([hidden])").waitFor();
    let conversation;
    const deadline = Date.now() + 650000;
    for (;;) {
        conversation = await call("ulvia/agents", "conversations.get", { conversationId: id }, true);
        if (conversation.runs.at(-1)?.state !== "running") {
            break;
        }
        if (Date.now() > deadline) {
            throw new Error("Native mutation journey timed out");
        }
        await Bun.sleep(2000);
    }
    await Bun.write(join(root, "browser-journey-result.json"), JSON.stringify(conversation, null, 2));
    expect(conversation.runs.at(-1)?.state).toBe("succeeded");
    const after = await call("ulvia/cms.content", "pages.get", { id: target.id }, true);
    expect(after.description).toBe(description);
    for (const field of ["title", "content", "visible"]) {
        expect(after[field]).toEqual(before[field]);
    }
    const sentinelAfter = await call("ulvia/cms.content", "pages.get", { id: sentinel.id }, true);
    for (const field of ["id", "title", "content", "revision", "visible"]) {
        expect(sentinelAfter[field]).toEqual(sentinel[field]);
    }
    await page.reload();
    await page.locator("#application:not([hidden])").waitFor();
    await page.locator("#messages").filter({ hasText: description }).waitFor();
    await page.screenshot({ path: join(root, "conversation.png"), fullPage: true });
    const anonymous = await browser.newContext();
    const response = await anonymous.request.fetch(
        `${config.origin}/.cms/call/ulvia/agents/agents/conversations/list`,
        { method: "QUERY", data: { limit: 5 } },
    );
    expect([401, 403]).toContain(response.status());
    await anonymous.close();
    await page.locator("#prompt").fill("Lis la page à nouveau, puis donne uniquement son titre. Aucune modification.");
    await page.locator("#send").click();
    await page.locator("#cancel:not([hidden])").waitFor();
    await page.locator("#cancel").click();
    const cancelledDeadline = Date.now() + 30000;
    let cancelled;
    for (;;) {
        cancelled = await call("ulvia/agents", "conversations.get", { conversationId: id }, true);
        if (cancelled.runs.at(-1)?.state !== "running") {
            break;
        }
        if (Date.now() > cancelledDeadline) {
            throw new Error("Cancellation did not settle");
        }
        await Bun.sleep(2000);
    }
    expect(cancelled.runs.at(-1)?.state).toBe("cancelled");
    expect(await call("ulvia/cms.content", "pages.get", { id: target.id }, true)).toEqual(after);
    expect(errors).toEqual([]);
    await Bun.write(
        join(root, "browser-journey-proof.json"),
        JSON.stringify(
            {
                passed: true,
                conversationId: id,
                targetId: target.id,
                revisionBefore: before.revision,
                revisionAfter: after.revision,
                reloadPreservedRun: true,
                scopedDescriptionEdit: true,
                sentinelUnchanged: true,
                cancellation: true,
                errors,
            },
            null,
            2,
        ),
    );
    console.log(
        "PASS: native CMS mutation, task scope, independent read-back, reload, cancellation and private access",
    );
} finally {
    await browser.close();
}
