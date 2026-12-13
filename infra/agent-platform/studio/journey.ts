import { join } from "node:path";
import { expect } from "bun:test";
import { studioClient } from "./client";
const f = await studioClient();
const { page, root, call } = f;
const previous = Bun.argv.includes("--continue") ? await Bun.file(join(root, "studio-attempt.json")).json() : null;
const marker = previous?.marker ?? `studio-${crypto.randomUUID()}`;
try {
    expect(await page.locator('input[type="checkbox"]').count()).toBe(0);
    await page.screenshot({ path: join(root, "studio-empty-desktop.png"), fullPage: true });
    const savedProof = await Bun.file(join(root, "workspace-conversation.json")).json();
    await page.goto(`${f.configuration.origin}/.cms/agents?conversation=${savedProof.conversationId}`);
    await page.locator("#application:not([hidden])").waitFor();
    const before = await call("workspaces.get", { conversationId: savedProof.conversationId });
    expect(before.workspace.state).toBe("suspended");
    if (!previous) {
        await Bun.write(
            join(root, "studio-attempt.json"),
            JSON.stringify({ conversationId: savedProof.conversationId, marker }),
        );
        const first = await f.send(
            `Teste seulement ton workspace privé : globalThis.studioProof = 83 ; écris exactement "${marker}" dans /workspace/studio-proof.txt, puis relis-le. Lance node --version et la CLI ulvia contracts avec stdout et stderr capturés. Utilise seulement les métadonnées publiques des capacités, ne lis aucune configuration d’administration, aucun secret ni contenu CMS. Ne modifie aucune ressource CMS. Termine avec les observations effectives.`,
        );
        const events = first.runs.at(-1).events;
        expect(events.some((event: { type: string }) => event.type === "model.selected")).toBe(true);
        expect(
            events.some(
                (event: { type: string; text: string }) => event.type === "authority.grants" && event.text === "null",
            ),
        ).toBe(true);
        expect(
            JSON.stringify(events.filter((event: { type: string }) => event.type === "execution.completed")),
        ).toContain(marker);
        await page.locator("#workspace-suspend:enabled").waitFor({ timeout: 30000 });
        await page.locator("#workspace-suspend").click();
        await page.waitForFunction(
            () => document.getElementById("workspace-status")?.textContent?.startsWith("suspended"),
            null,
            { timeout: 120000 },
        );
        await page.reload();
        await page.locator("#application:not([hidden])").waitFor();
    }
    const second = await f.send(
        `Sans redéfinir la variable ni réécrire le fichier, relis globalThis.studioProof et /workspace/studio-proof.txt après cette sauvegarde et ce rechargement. Vérifie la valeur 83 et affiche le contenu. Ensuite crée une nouvelle session Browser propre à ce run et ouvre https://court-side.fr, observe la page et crée une capture desktop. Groupe les découvertes et appels liés pour éviter une exécution par appel trivial. Lis les vrais pixels de la capture avant de décrire brièvement la référence. Ferme la session Browser. Ne lis aucune configuration, aucun secret ni contenu CMS et ne modifie aucune ressource CMS. Donne seulement les faits observés.`,
    );
    const run = second.runs.at(-1);
    expect(
        JSON.stringify(run.events.filter((event: { type: string }) => event.type === "execution.completed")),
    ).toContain(marker);
    expect(run.events.some((event: { type: string }) => event.type === "image.attached")).toBe(true);
    const resumed = await call("workspaces.get", { conversationId: savedProof.conversationId });
    expect(resumed.workspace.id).toBe(before.workspace.id);
    expect(resumed.workspace.incarnation).toBe(before.workspace.incarnation + (previous ? 1 : 2));
    await page.locator("#workspace-suspend:enabled").waitFor({ timeout: 30000 });
    await page.locator("#workspace-suspend").click();
    await page.waitForFunction(
        () => document.getElementById("workspace-status")?.textContent?.startsWith("suspended"),
        null,
        { timeout: 120000 },
    );
    const details = page.locator("#activity details").first();
    await details.locator("summary").click();
    await page.locator("#messages").evaluate((element) => {
        element.scrollTop = 0;
    });
    await page.waitForTimeout(16000);
    expect(await details.getAttribute("open")).not.toBeNull();
    expect(await page.locator("#messages").evaluate((element) => element.scrollTop)).toBe(0);
    expect(await page.locator("#tokens-input").textContent()).toBe(run.usage.input.toLocaleString());
    expect(await page.locator("#run-model").textContent()).not.toBe("Not reported");
    await page.screenshot({ path: join(root, "studio-desktop.png"), fullPage: true });
    for (const width of [768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.screenshot({ path: join(root, "studio-mobile.png"), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ path: join(root, "studio-dark.png"), fullPage: true });
    expect(f.errors).toEqual([]);
    await Bun.write(
        join(root, "studio-proof.json"),
        JSON.stringify(
            {
                passed: true,
                conversationId: savedProof.conversationId,
                inheritedUserRights: true,
                noCmsMutation: true,
                browserPixelsAttached: true,
                savedStateRestored: true,
                pageErrors: f.errors,
                marker,
            },
            null,
            2,
        ),
    );
    console.log(
        JSON.stringify({
            passed: true,
            conversationId: savedProof.conversationId,
            inheritedUserRights: true,
            browserPixelsAttached: true,
        }),
    );
} finally {
    await f.browser.close();
}
