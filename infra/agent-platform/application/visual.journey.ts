import { chromium } from "playwright";
import { expect } from "bun:test";
import { join, resolve } from "node:path";
import type { CaptureMetadata } from "@bernouy/content/captures";
import { encodeHttpParameter } from "@bernouy/ulvia-sources/language/bindings";
const root = resolve(import.meta.dir, "../../../artifacts/agent-system/visual");
const config = await Bun.file(join(root, "configuration.json")).json();
const credentials = await Bun.file(join(root, "administrator.json")).json();
const browser = await chromium.launch({
    headless: true,
    chromiumSandbox: true,
    args: [`--host-resolver-rules=MAP ${new URL(config.origin).hostname} 127.0.0.1`],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const allowed = new Set([
    "ulvia/cms.authoring/get-connection",
    "ulvia/cms.authoring/list-namespaces",
    "ulvia/cms.authoring/get-collection-sources",
    "ulvia/cms.authoring/prepare-collection",
    "ulvia/cms.authoring/list-preparations",
    "ulvia/cms.authoring/capture-prepared-example",
    "ulvia/cms.installations/list-collection-installations",
    "ulvia/cms.content/pages.capture",
    "ulvia/cms.content/examples.capture",
]);
try {
    await page.goto(`${config.origin}/.cms/agents`);
    await page.locator("#email").fill(credentials.email);
    await page.locator("#password").fill(credentials.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.locator("#application:not([hidden])").waitFor();
    // This historical preparation-only journey deliberately narrows the new default user authority.
    const grants = await page.evaluate(
        async (identities) =>
            Promise.all(
                identities.map(async (identity) => {
                    const contractId = identity.slice(0, identity.lastIndexOf("/")),
                        capabilityId = identity.slice(identity.lastIndexOf("/") + 1);
                    const url = new URL("/.cms/client/capabilities", location.origin);
                    url.search = new URLSearchParams({
                        contractId,
                        capabilityId,
                        includeInput: "true",
                        limit: "1",
                    }).toString();
                    const response = await fetch(url);
                    const value = await response.json();
                    if (!response.ok || !value.items?.[0]?.definitionJson) {
                        throw new Error("Preparation scope unavailable");
                    }
                    return {
                        contractId,
                        capabilityId,
                        allowedInputKeys: Object.keys(JSON.parse(value.items[0].definitionJson).input.properties),
                        inputEqualsJson: "{}",
                    };
                }),
            ),
        [...allowed],
    );
    await page.route("**/agents/runs/create", async (route) => {
        const body = route.request().postDataJSON();
        expect(body.grants).toBeUndefined();
        await route.continue({ postData: JSON.stringify({ ...body, grants }) });
    });
    const conversation = (id: string) =>
        page.evaluate(async (id) => {
            const response = await fetch("/.cms/call/ulvia/agents/agents/conversations/get", {
                method: "QUERY",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ conversationId: id }),
            });
            if (!response.ok) {
                throw new Error(`Conversation read failed (${response.status})`);
            }
            return response.json();
        }, id);
    await page
        .locator("#prompt")
        .fill(
            "Prépare une collection privée qui reproduit la première vue de la page d'accueil de https://court-side.fr : menu, grand hero terracotta, textes et boutons, puis bandeau d'arguments en bas. Examine réellement la référence et ses pixels sur desktop et mobile. Découvre les outils, lis les guides de sources et crée les composants réutilisables nécessaires via Authoring dans le namespace local courtside-lab, déjà détenu par cette instance. La connexion au Registry local est configurée. Prépare une version 0.1.0 avec des exemples desktop et mobile éditables, capture ces exemples préparés et regarde leurs pixels pour corriger les écarts. Tu es autorisé à préparer et prévisualiser seulement : ne publie rien, n'installe rien, ne modifie aucune page ni thème. Termine avec l'identité exacte du candidat, son preparationId et digest, les vérifications faites et les limites observées.",
        );
    await page.locator("#send").click();
    await page.waitForURL(/conversation=/);
    await page.locator("#cancel:not([hidden])").waitFor();
    const id = new URL(page.url()).searchParams.get("conversation")!;
    await Bun.write(join(root, "design-conversation.json"), JSON.stringify({ conversationId: id }));
    let result,
        previous = -1;
    const deadline = Date.now() + 1250000;
    for (;;) {
        result = await conversation(id);
        const run = result.runs.at(-1);
        if (run.steps !== previous) {
            console.log(
                JSON.stringify({ state: run.state, steps: run.steps, knownTokens: run.usage.input + run.usage.output }),
            );
            previous = run.steps;
        }
        if (run.state !== "running") {
            break;
        }
        if (Date.now() > deadline) {
            throw new Error("Private design preparation timed out");
        }
        await Bun.sleep(2000);
    }
    await Bun.write(join(root, "design-result.json"), JSON.stringify(result, null, 2));
    expect(result.runs.at(-1).state).toBe("succeeded");
    const receipts = result.runs
        .at(-1)
        .events.filter((e: { type: string }) => e.type === "capability.result")
        .flatMap((e: { text: string }) => {
            try {
                return [JSON.parse(e.text)];
            } catch {
                return [];
            }
        });
    const candidate = receipts
        .filter(
            (r: { capabilityId: string; result: { valid?: boolean } }) =>
                r.capabilityId === "prepare-collection" && r.result.valid,
        )
        .at(-1)?.result;
    expect(candidate?.preparationId).toBeDefined();
    const captures = receipts
        .filter((r: { capabilityId: string }) => r.capabilityId === "capture-prepared-example")
        .map((r: { result: CaptureMetadata }) => r.result)
        .filter(
            (capture: CaptureMetadata) =>
                capture.source.kind === "prepared-example" &&
                capture.source.revision === candidate.preparationId &&
                capture.source.releaseDigest === candidate.digest,
        );
    const desktop = captures.findLast((capture: CaptureMetadata) => capture.width >= 1200);
    const mobile = captures.findLast((capture: CaptureMetadata) => capture.width >= 320 && capture.width <= 480);
    expect(desktop).toBeDefined();
    expect(mobile).toBeDefined();
    for (const [index, capture] of [desktop!, mobile!].entries()) {
        const bytes = await page.evaluate(
            async (id) => {
                const response = await fetch(`/.cms/call/ulvia/cms.content/captures/image?captureId=${id}`);
                if (!response.ok) {
                    throw new Error(`Independent capture read failed (${response.status})`);
                }
                return Array.from(new Uint8Array(await response.arrayBuffer()));
            },
            encodeHttpParameter({ type: "string", maxLength: 36, format: "uuid" }, capture.captureId),
        );
        const png = new Uint8Array(bytes);
        expect(png.length).toBe(capture.byteLength);
        expect(`sha256:${new Bun.CryptoHasher("sha256").update(png).digest("hex")}`).toBe(capture.digest);
        const header = new DataView(png.buffer, png.byteOffset, png.byteLength);
        expect(header.getUint32(16)).toBe(capture.width);
        expect(header.getUint32(20)).toBe(capture.height);
        await Bun.write(join(root, `design-preview-${index}.png`), png);
    }
    const proof = {
        passed: true,
        conversationId: id,
        candidate,
        captures,
        imageInputs: result.runs.at(-1).events.filter((e: { type: string }) => e.type === "image.attached").length,
        publicationGranted: false,
        installationGranted: false,
        pageMutationGranted: false,
    };
    await Bun.write(join(root, "design-proof.json"), JSON.stringify(proof, null, 2));
    console.log(
        JSON.stringify({
            passed: true,
            conversationId: id,
            preparationId: candidate.preparationId,
            digest: candidate.digest,
            captures: captures.length,
            imageInputs: proof.imageInputs,
        }),
    );
} finally {
    await browser.close();
}
