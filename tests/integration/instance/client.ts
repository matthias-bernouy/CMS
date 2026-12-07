import { expect } from "bun:test";
import { chromium } from "playwright";
import { UlviaClient, UlviaClientError } from "@bernouy/ulvia-client";
import type { CapabilitySummary, CallOptions } from "@bernouy/ulvia-client";
import { repositoryApi } from "./repository/client";

/** Real password/session login issues an account-owned PAT; all content calls use the native SDK. */
export async function connectClient(
    cmsUrl: string,
    administrator: { email: string; password: string },
    browserOptions: { executablePath?: string } = {},
) {
    const api = repositoryApi(cmsUrl);
    const session = await api.session(administrator.email, administrator.password);
    const pat = await api.pat(session.cookie);
    const client = new UlviaClient({ origin: cmsUrl, token: () => pat.token, timeoutMs: 60_000 });
    const browser = await chromium.launch({ headless: true, ...browserOptions });
    try {
        const page = await browser.newPage();
        await page.context().addCookies(
            session.cookie.split("; ").map((value) => {
                const separator = value.indexOf("=");
                return {
                    name: value.slice(0, separator),
                    value: value.slice(separator + 1),
                    url: cmsUrl,
                    httpOnly: true,
                };
            }),
        );
        const capabilities: CapabilitySummary[] = [];
        const refreshCapabilities = async () => {
            const all: CapabilitySummary[] = [];
            let cursor: string | undefined;
            for (let count = 0; count < 32; count++) {
                const result = await client.discover({ limit: 50, cursor });
                all.push(...result.items);
                cursor = result.nextCursor ?? undefined;
                if (!cursor) {
                    capabilities.splice(0, capabilities.length, ...all);
                    return;
                }
            }
            throw new Error("Native capability catalogue exceeded the pagination budget");
        };
        await refreshCapabilities();
        const call = (
            contract: string,
            capability: string,
            input: Readonly<Record<string, unknown>> = {},
            options?: CallOptions,
        ): Promise<any> => client.call(contract, capability, input, options);
        return {
            client,
            page,
            browser,
            token: pat.token,
            capabilities,
            refreshCapabilities,
            call,
            async attempt(
                contract: string,
                capability: string,
                input: Readonly<Record<string, unknown>>,
                options?: CallOptions,
            ) {
                try {
                    return { kind: "success" as const, output: await call(contract, capability, input, options) };
                } catch (error) {
                    if (!(error instanceof UlviaClientError)) {
                        throw error;
                    }
                    return { kind: "refusal" as const, error };
                }
            },
            async revoke() {
                const response = await api.request(
                    "ulvia/cms.access",
                    `/personal-access-tokens/${encodeURIComponent(pat.id)}`,
                    "DELETE",
                    undefined,
                    { cookie: session.cookie },
                );
                expect(response.status).toBe(200);
                await response.body?.cancel();
                client.clearSchemaCache();
            },
        };
    } catch (error) {
        await browser.close();
        throw error;
    }
}
