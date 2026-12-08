import { expect } from "bun:test";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { UpgradeFixture } from "../fixture";
import { writeSdkContractFixture } from "../../../../authoredContractFixture";

export const hash = (value: string) => createHash("sha256").update(value).digest("hex");

/** Publish actual immutable bytes with the candidate CLI into the historical Registry. */
export async function publishRegistryFixture(f: UpgradeFixture, token: string) {
    const bridge = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(request) {
            const url = new URL(request.url);
            const headers = new Headers(request.headers);
            headers.set("host", new URL(f.origin).host);
            if (headers.has("origin")) {
                if (headers.get("origin") !== bridge.url.origin) {
                    return new Response(null, { status: 403 });
                }
                headers.set("origin", f.origin);
            }
            return fetch(`http://127.0.0.1:${f.environment.ULVIA_HTTP_PORT}${url.pathname}${url.search}`, {
                method: request.method,
                headers,
                redirect: "manual",
                ...(request.method === "GET" || request.method === "HEAD" ? {} : { body: request.body }),
                signal: AbortSignal.any([request.signal, AbortSignal.timeout(60000)]),
            });
        },
    });
    try {
        const source = await writeSdkContractFixture(join(f.root, "cms.secrets"), "ulvia/cms.secrets");
        expect(await f.run("new", ["release", source])).toBe(0);
        expect(await f.run("new", ["repository", "login", bridge.url.origin], { ULVIA_REPOSITORY_TOKEN: token })).toBe(
            0,
        );
        expect(await f.run("new", ["namespace", "claim", "ulvia"], { ULVIA_REPOSITORY_TOKEN: token })).toBe(0);
        expect(await f.run("new", ["push", "ulvia/cms.secrets@1.1.0"], { ULVIA_REPOSITORY_TOKEN: token })).toBe(0);
        expect(await f.run("new", ["repository", "logout"])).toBe(0);
    } finally {
        bridge.stop(true);
    }
}
