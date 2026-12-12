import { expect } from "bun:test";
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { repositoryApi } from "../../../../../../../../tests/integration/instance/repository/client";
import { signInForSetup, selectEmptySite } from "../../../edgeSmoke/setup";
import { seedPresentation } from "../faults/presentation";
import { until } from "../runtime/database";
import type { UpgradeFixture } from "../fixture";

/** Four real hosted sites complement Control; all writes use the predecessor HTTP APIs. */
export async function seedSourceDemos(f: UpgradeFixture) {
    const administrator = JSON.parse(
        await readFile(join(f.paths.services, "credentials/control-administrator.json"), "utf8"),
    );
    const control = repositoryApi(f.origin);
    const session = await control.session(administrator.email, administrator.password);
    const actor = await control.pat(session.cookie);
    const sites = [];
    const browser = await chromium.launch({ headless: true });
    try {
        for (let index = 0; index < 4; index++) {
            const hostname = `source-demo-${index}.localhost`;
            const origin = `http://${hostname}:${f.environment.ULVIA_HTTP_PORT}`;
            const credentials = { email: `source-demo-${index}@ulvia.local`, password: `Demo-${crypto.randomUUID()}` };
            const input = {
                requestId: crypto.randomUUID(),
                label: `Source demo ${index}`,
                origin,
                administrator: credentials,
            };
            const created = await until(async () => {
                const response = await control.request(
                    "ulvia/cms.hosting",
                    "/hosting/instances.create",
                    "POST",
                    input,
                    actor,
                );
                expect(response.status, await response.clone().text()).toBe(200);
                const result = await response.json();
                if (result.instance.status === "failed") {
                    throw new Error("Demo instance provisioning failed");
                }
                return result.instance.status === "ready" ? result.instance : null;
            });
            const page = await browser.newPage();
            try {
                await signInForSetup(page, { origin, administrator: credentials });
                await page.getByRole("button", { name: "A Repository address", exact: false }).click();
                await page.getByLabel("Repository address", { exact: true }).fill(f.origin);
                await page.getByRole("button", { name: "Use this Repository", exact: false }).click();
                await selectEmptySite(page);
            } finally {
                await page.close();
            }
            const api = repositoryApi(origin);
            const login = await api.session(credentials.email, credentials.password);
            const pat = await api.pat(login.cookie);
            await seedPresentation((path, method, input) => api.request("ulvia/cms.content", path, method, input, pat));
            const readPages = async () => {
                const response = await api.request("ulvia/cms.content", "/pages/list", "QUERY", { limit: 25 }, pat);
                expect(response.ok, await response.clone().text()).toBe(true);
                return response.json();
            };
            sites.push({ origin, credentials, api, actor: pat, id: created.id, before: await readPages(), readPages });
        }
    } finally {
        await browser.close();
    }
    return {
        async verify() {
            for (const site of sites) {
                expect(await site.readPages()).toEqual(site.before);
                expect((await site.api.session(site.credentials.email, site.credentials.password)).administrator).toBe(
                    true,
                );
                const response = await fetch(`${site.origin}/upgrade-error`, {
                    redirect: "manual",
                    signal: AbortSignal.timeout(10_000),
                });
                expect(response.status).toBe(200);
                expect(await response.text()).toContain("Our historical maintenance design");
            }
            const denied = await sites[1]!.api.request(
                "ulvia/cms.content",
                "/pages/list",
                "QUERY",
                { limit: 25 },
                sites[0]!.actor,
            );
            expect([401, 403]).toContain(denied.status);
            await denied.body?.cancel();
        },
    };
}
