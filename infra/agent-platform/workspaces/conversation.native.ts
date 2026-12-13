import { chromium } from "playwright";
import { expect } from "bun:test";
import { join, resolve } from "node:path";
const root = resolve(import.meta.dir, "../../../artifacts/agent-system/visual"),
    configuration = await Bun.file(join(root, "configuration.json")).json(),
    credentials = await Bun.file(join(root, "administrator.json")).json();
if (configuration.origin !== "http://agent-visual.localhost:18800") {
    throw new Error("Only the isolated visual fixture is authorized");
}
process.umask(0o077);
const browser = await chromium.launch({
    headless: true,
    chromiumSandbox: true,
    args: [`--host-resolver-rules=MAP ${new URL(configuration.origin).hostname} 127.0.0.1`],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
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
const previous = Bun.argv.includes("--reuse") ? await Bun.file(join(root, "workspace-conversation.json")).json() : null;
const marker = previous?.marker ?? `workspace-proof-${crypto.randomUUID()}`;
let baseRuns = 0;
let conversationId = "";
async function send(message: string, number: number) {
    await page.locator("#send:enabled").waitFor({ timeout: 60000 });
    await page.locator("#prompt").fill(message);
    const accepted = page.waitForResponse(
        (response) => response.url().endsWith("/agents/runs/create") && response.request().method() === "POST",
    );
    await page.locator("#send").click();
    expect((await accepted).status()).toBe(200);
    await page.waitForURL(/conversation=/);
    conversationId = new URL(page.url()).searchParams.get("conversation")!;
    await Bun.write(join(root, "workspace-conversation.json"), JSON.stringify({ conversationId, marker }));
    const deadline = Date.now() + 1250000;
    let last = "";
    for (;;) {
        const conversation = await call("conversations.get", { conversationId });
        const run = conversation.runs.at(-1),
            progress = `${run?.state}:${run?.steps}`;
        if (progress !== last) {
            console.log(JSON.stringify({ run: number, state: run?.state, steps: run?.steps }));
            last = progress;
        }
        if (conversation.runs.length >= baseRuns + number && run.state !== "running") {
            await Bun.write(join(root, `workspace-run-${number}.json`), JSON.stringify(conversation, null, 2));
            expect(run.state, run.error ?? conversation.messages.at(-1)?.text).toBe("succeeded");
            expect(run.usageUncertain).toBe(false);
            expect(run.events.some((event: { type: string }) => event.type === "execution.completed")).toBe(true);
            return conversation;
        }
        if (Date.now() > deadline) {
            throw new Error("Conversation proof deadline exceeded");
        }
        await Bun.sleep(2000);
    }
}
try {
    await page.goto(`${configuration.origin}/.cms/agents`);
    await page.locator("#email").fill(credentials.email);
    await page.locator("#password").fill(credentials.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.locator("#application:not([hidden])").waitFor();
    if (previous) {
        await page.goto(
            `${configuration.origin}/.cms/agents?conversation=${encodeURIComponent(previous.conversationId)}`,
        );
        await page.locator("#application:not([hidden])").waitFor();
        baseRuns = (await call("conversations.get", { conversationId: previous.conversationId })).runs.length;
        if (Bun.argv.includes("--recover")) {
            const status = await call("workspaces.get", { conversationId: previous.conversationId });
            if (status.workspace?.state === "failed") {
                await call(
                    "workspaces.recover",
                    {
                        conversationId: previous.conversationId,
                        expectedIncarnation: status.workspace.incarnation,
                        expectedRevision: status.workspace.revision,
                        acknowledgeMemoryLoss: true,
                    },
                    false,
                );
                await page.reload();
                await page.locator("#application:not([hidden])").waitFor();
            }
        }
        if (Bun.argv.includes("--continue")) {
            baseRuns--;
            conversationId = previous.conversationId;
        }
    }
    await page.route("**/agents/runs/create", async (route) => {
        const input = route.request().postDataJSON();
        if (input.grants !== undefined) {
            await route.abort();
            throw new Error("This proof grants no CMS mutation");
        }
        await route.continue({ postData: JSON.stringify({ ...input, grants: [] }) });
    });
    const first = Bun.argv.includes("--continue")
        ? await call("conversations.get", { conversationId: previous.conversationId })
        : await send(
              `Vérifie ton workspace privé maintenant. Exécute réellement du JavaScript : globalThis.workspaceProof = 67 ; écris exactement "${marker}" dans /workspace/persistence-proof.txt. Lance node --version et ulvia contracts comme processus en capturant stdout et stderr. Importe zod et valide un texte. Relis le fichier indépendamment et affiche la variable, le texte exact et les résultats des outils. Ne modifie aucune ressource CMS, aucune page, aucun thème, aucune collection. Termine avec les preuves observées.`,
              1,
          );
    expect(JSON.stringify(first.runs.at(-1).events)).toContain(marker);
    const active = await call("workspaces.get", { conversationId });
    expect(["active", "suspended"]).toContain(active.workspace.state);
    expect(active.operation).toBeNull();
    if (active.workspace.state === "active") {
        await page.locator("#workspace-suspend:enabled").waitFor({ timeout: 30000 });
        await page.locator("#workspace-suspend").click();
        await page.waitForFunction(
            () => document.querySelector("#workspace-status")?.textContent?.startsWith("suspended"),
            null,
            { timeout: 120000 },
        );
    }
    const saved = await call("workspaces.get", { conversationId });
    expect(saved.workspace.state).toBe("suspended");
    expect(saved.workspace.savedGeneration).toBe(
        active.workspace.savedGeneration + (active.workspace.state === "active" ? 1 : 0),
    );
    expect(saved.workspace.snapshotBytes).toBeGreaterThan(0);
    await page.reload();
    await page.locator("#application:not([hidden])").waitFor();
    await page.waitForFunction(() => document.querySelector("#workspace-status")?.textContent?.startsWith("suspended"));
    const second = await send(
        `Vérifie la reprise de ce même workspace après sauvegarde et rechargement. Sans redéfinir la variable ni réécrire le fichier, exécute du JavaScript pour lire globalThis.workspaceProof et /workspace/persistence-proof.txt, vérifie que la valeur vaut 67 et affiche le contenu. Lance aussi la CLI ulvia contracts avec stdout/stderr capturés. Ne modifie aucune ressource CMS. Donne seulement les observations effectivement obtenues.`,
        2,
    );
    const completed = second.runs
        .at(-1)
        .events.filter((event: { type: string }) => event.type === "execution.completed");
    expect(JSON.stringify(completed)).toContain(marker);
    expect(JSON.stringify(completed)).toContain("67");
    const resumed = await call("workspaces.get", { conversationId });
    expect(resumed.workspace.id).toBe(active.workspace.id);
    expect(resumed.workspace.incarnation).toBe(active.workspace.incarnation + 1);
    expect(resumed.workspace.state).toBe("active");
    await page.locator("#workspace-suspend:enabled").waitFor({ timeout: 30000 });
    await page.locator("#workspace-suspend").click();
    await page.waitForFunction(
        () => document.querySelector("#workspace-status")?.textContent?.startsWith("suspended"),
        null,
        { timeout: 120000 },
    );
    const final = await call("workspaces.get", { conversationId });
    expect(final.workspace.savedGeneration).toBe(saved.workspace.savedGeneration + 1);
    expect(errors).toEqual([]);
    await page.screenshot({ path: join(root, "workspace-conversation.png"), fullPage: true });
    await Bun.write(
        join(root, "workspace-conversation-proof.json"),
        JSON.stringify(
            { passed: true, conversationId, marker, active, saved, resumed, final, pageErrors: errors },
            null,
            2,
        ),
    );
    console.log(
        JSON.stringify({
            passed: true,
            conversationId,
            generations: final.workspace.savedGeneration,
            privateWorkspaceId: final.workspace.id,
            noCmsMutationGrant: true,
        }),
    );
} finally {
    await browser.close();
}
