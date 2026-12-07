import { expect } from "bun:test";
import { UlviaClient } from "@bernouy/ulvia-client";
import { chromium } from "playwright";
import { repositoryApi } from "../instance/repository/client";

export async function connectClient(origin: string, administrator: { email: string; password: string }) {
    const api = repositoryApi(origin);
    const session = await api.session(administrator.email, administrator.password);
    const pat = await api.pat(session.cookie);
    const client = new UlviaClient({ origin, token: () => pat.token, timeoutMs: 60_000 });
    return {
        client,
        call: (contract: string, capability: string, input: Record<string, unknown> = {}) =>
            client.call<Record<string, any>>(contract, capability, input),
        async close() {
            const response = await api.request(
                "ulvia/cms.access",
                `/personal-access-tokens/${pat.id}`,
                "DELETE",
                undefined,
                session,
            );
            expect(response.ok).toBe(true);
            await response.body?.cancel();
        },
    };
}
export async function connectClientBrowser(origin: string, administrator: { email: string; password: string }) {
    const connection = await connectClient(origin, administrator);
    try {
        const browser = await chromium.launch({ headless: true });
        return {
            ...connection,
            browser,
            async close() {
                try {
                    await connection.close();
                } finally {
                    await browser.close();
                }
            },
        };
    } catch (error) {
        await connection.close();
        throw error;
    }
}
