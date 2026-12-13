import { seedLegacyCollection } from "./collections";
import { expect } from "bun:test";
import { chromium } from "playwright";
import { join } from "node:path";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { repositoryApi } from "../../../../../../../../tests/integration/instance/repository/client";
import { formsCandidate, selectForms } from "./legacyForms";
import { signInForSetup, selectEmptySite } from "../../../edgeSmoke/setup";
import { seedPresentation } from "../faults/presentation";
import { database, until } from "../runtime/database";
import type { UpgradeFixture } from "../fixture";
import { hash, publishRegistryFixture } from "./registry";

export async function seedSystem(f: UpgradeFixture) {
    const administrator = JSON.parse(
        await readFile(join(f.paths.services, "credentials/control-administrator.json"), "utf8"),
    );
    const browser = await chromium.launch({ headless: true });
    try {
        const page = await browser.newPage();
        await signInForSetup(page, { origin: f.origin, administrator });
        await page.getByRole("button", { name: "A new Repository", exact: false }).click();
        await selectEmptySite(page);
    } finally {
        await browser.close();
    }
    const api = repositoryApi(f.origin);
    const session = await api.session(administrator.email, administrator.password);
    const actor = await api.pat(session.cookie);
    const call = async (contract: string, path: string, method = "GET", input?: unknown) => {
        const response = await api.request(contract, path, method, input, actor);
        expect(response.ok, `${method} ${contract}${path}: ${response.status}`).toBe(true);
        return response.json();
    };
    await seedPresentation((path, method, input) => api.request("ulvia/cms.content", path, method, input, actor));
    expect((await formsCandidate(f.origin, session.cookie)).version).toBe(f.predecessorFormsVersion);
    await selectForms(f.origin, session.cookie);
    const form = (path: string, input: unknown, method = "POST") => call("ulvia/cms.forms", path, method, input);
    const formId = crypto.randomUUID();
    const draft = {
        title: "Retained system upgrade form",
        locale: "en",
        accessMode: "public",
        retentionDays: 7,
        fields: [{ id: "message", kind: "text", label: "Message", required: true }],
        messages: { success: "Received", closed: "Closed" },
    };
    await form("/forms/v2/create", { formId, draft });
    await form("/forms/v2/publish", { formId, expectedRevision: 1 });
    await form("/forms/v2/availability", { formId, expectedRevision: 2, availability: "open" }, "PUT");
    const submission = {
        formId,
        formVersion: 1,
        attemptId: crypto.randomUUID(),
        answers: [{ fieldId: "message", kind: "text", text: "Retained answer" }],
    };
    const receipt = await form("/forms/v2/submit", submission);
    const observed = await database(f);
    try {
        await until(
            async () =>
                (await observed.db.collection("form_submissions").findOne({ _id: submission.attemptId }))?.record.event
                    ?.state === "accepted",
        );
    } finally {
        await observed.client.close();
    }
    const before = await form("/submissions/v2/get", { receiptId: submission.attemptId }, "QUERY");
    await publishRegistryFixture(f, actor.token);
    await call("ulvia/cms.authoring", "/configure-connection", "POST", { token: actor.token });
    const collections = await seedLegacyCollection(f, call);
    const info = await call("ulvia/repository", "/v1/info");
    const namespaces = await call("ulvia/repository", "/v1/namespaces");
    const legacyRelease = () =>
        api.request("ulvia/repository", "/v1/releases/contract/ulvia/ulvia%2Fcms.secrets/1.1.0");
    const release = await legacyRelease();
    expect(release.status).toBe(200);
    const published = hash(await release.text());
    const roots = (await readdir(f.paths.cmsFiles)).filter((id) => id.startsWith("instance-"));
    expect(roots).toHaveLength(1);
    const retained = join(f.paths.cmsFiles, roots[0]!, "repository/contracts/ulvia/cms.secrets/1.1.0.json");
    expect(hash(await readFile(retained, "utf8"))).toBe(published);
    const keys = hash(await readFile(join(f.paths.services, "runtime.json"), "utf8"));
    const file = join(f.paths.cmsFiles, "system-upgrade-retained-file");
    await writeFile(file, "historical file payload");
    const pages = await call("ulvia/cms.content", "/pages/list", "QUERY", { limit: 25 });
    const verify = async (name: "old" | "new") => {
        await f.assertImage(name);
        await collections.verify();
        const previous = await legacyRelease();
        if (name === "old") {
            expect((await formsCandidate(f.origin, session.cookie)).version).toBe(f.predecessorFormsVersion);
            expect(previous.status).toBe(200);
            expect(hash(await previous.text())).toBe(published);
        } else {
            await previous.body?.cancel();
            expect([400, 404, 422]).toContain(previous.status);
            const state = await call("ulvia/cms.installations", "/sources/selections/get");
            const forms = (
                await readFile(
                    join(import.meta.dir, "../../../../../dist/bootstrap/sources/cms.forms/definition.json"),
                    "utf8",
                )
            ).trim();
            expect(state.selections).toContainEqual(
                expect.objectContaining({
                    sourceId: "ulvia/cms.forms",
                    version: JSON.parse(forms).version,
                    digest: "sha256:" + hash(forms),
                }),
            );
            expect(state.selections).toContainEqual(expect.objectContaining({ sourceId: "ulvia/repository" }));
        }
        expect(await call("ulvia/repository", "/v1/info")).toEqual(info);
        expect(await call("ulvia/repository", "/v1/namespaces")).toEqual(namespaces);
        expect(hash(await readFile(retained, "utf8"))).toBe(published);
        expect(await call("ulvia/cms.content", "/pages/list", "QUERY", { limit: 25 })).toEqual(pages);
        expect(await form("/submissions/v2/get", { receiptId: submission.attemptId }, "QUERY")).toEqual(before);
        expect(await form("/forms/v2/submit", submission)).toEqual(receipt);
        expect(await readFile(file, "utf8")).toBe("historical file payload");
        expect(hash(await readFile(join(f.paths.services, "runtime.json"), "utf8"))).toBe(keys);
        const loggedIn = await api.session(administrator.email, administrator.password);
        expect(loggedIn.administrator).toBe(true);
    };
    return {
        legacy: () => verify("old"),
        current: () => verify("new"),
        form,
        submission,
        verifyCollectionExports: collections.exports,
    };
}
