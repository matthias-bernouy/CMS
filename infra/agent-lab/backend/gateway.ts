import { UlviaClient } from "@bernouy/ulvia-client";
import type { LabConfig } from "./types";

export async function nativeRequest(config: LabConfig, path: string, init: RequestInit = {}, origin = config.origin) {
    const headers = new Headers(init.headers);
    headers.set("host", new URL(origin).host);
    const response = await fetch(new URL(path, config.edgeUrl), { ...init, headers, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        throw new Error("Unexpected CMS redirect refused");
    }
    return response;
}
export async function nativeJson(
    config: LabConfig,
    path: string,
    cookie: string,
    method = "GET",
    input?: unknown,
    origin = config.origin,
) {
    const response = await nativeRequest(
        config,
        path,
        {
            method,
            headers: { cookie, origin, ...(input === undefined ? {} : { "content-type": "application/json" }) },
            ...(input === undefined ? {} : { body: JSON.stringify(input) }),
            signal: AbortSignal.timeout(30_000),
        },
        origin,
    );
    const body = await response.json();
    if (!response.ok) {
        throw new Error(`CMS refused request (${response.status}): ${body.error?.code ?? "request_failed"}`);
    }
    return body;
}
export async function administrator(config: LabConfig, cookie: string): Promise<string> {
    if (!cookie || cookie.length > 8192) {
        throw new Error("Administrator sign-in required");
    }
    const actor = await nativeJson(config, "/.cms/call/ulvia/cms.access/resolve-actor", cookie);
    if (actor.state !== "authenticated" || actor.administrator !== true || typeof actor.subjectId !== "string") {
        throw new Error("Administrator sign-in required");
    }
    return actor.subjectId;
}
export function sdk(config: LabConfig, token: string) {
    return new UlviaClient({
        origin: config.origin,
        token: () => token,
        timeoutMs: 30_000,
        fetch: Object.assign(
            async (url: Parameters<typeof fetch>[0], init: Parameters<typeof fetch>[1]) => {
                const target = new URL(String(url));
                if (target.origin !== config.origin) {
                    throw new Error("Cross-origin CMS request refused");
                }
                return nativeRequest(config, `${target.pathname}${target.search}`, init);
            },
            { preconnect: () => {} },
        ),
    });
}
export async function mintToken(config: LabConfig, cookie: string) {
    return nativeJson(config, "/.cms/call/ulvia/cms.access/personal-access-tokens", cookie, "POST", {
        name: "Private agent lab run",
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    });
}
export async function revokeToken(config: LabConfig, cookie: string, id: string) {
    await nativeJson(
        config,
        `/.cms/call/ulvia/cms.access/personal-access-tokens/${encodeURIComponent(id)}`,
        cookie,
        "DELETE",
    );
}
