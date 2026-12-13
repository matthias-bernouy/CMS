import { expect, test } from "bun:test";
import { NOOP_LOGGER } from "@bernouy/logging";
import { RESOURCE_HEADER } from "@bernouy/cms-gateway/protocol";
import { readRuntimeEnv } from "../../../src/runtimeEnv";
import { ResponseCache } from "../../../src/runtime/resources/cache/ResponseCache";
import { mountSourceEdge } from "../../../src/runtime/hosting/sources/edge";
import { sourceTransport } from "../../../src/runtime/hosting/sources/transport";

test("Source Edge retains shared freshness privately and never reuses a credentialed or private response", async () => {
    const origin = "https://site.test";
    const env = readRuntimeEnv({
        CMS_HOSTING_PROVIDER_URL: "https://host.test",
        CMS_HOSTING_EDGE_SECRET: "a".repeat(64),
    });
    let calls = 0;
    const cache = new ResponseCache({ validatedRevision: () => "current" });
    const edge = mountSourceEdge(env, origin, NOOP_LOGGER, cache, {
        ...sourceTransport(env.CMS_HOSTING_PROVIDER_URL, { token: async () => "unused" }),
        entry: async () => ({ pending: false }),
        resource: async (request, _input, anonymous) => {
            calls++;
            const headers = {
                "content-type": "text/html",
                "cache-control": request.url.endsWith("/private")
                    ? "private, no-store"
                    : "public, max-age=0, s-maxage=60",
            };
            return new Response(anonymous ? "anonymous" : "personal", {
                headers: { [RESOURCE_HEADER]: JSON.stringify({ status: 200, headers }) },
            });
        },
    });
    const read = async (path: string, credential = false) => {
        const response = await edge.handle(
            new Request(origin + path, {
                headers: credential ? { authorization: "Bearer example" } : {},
            }),
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).not.toContain("s-maxage");
        expect(await response.text()).toBe(credential ? "personal" : "anonymous");
        return response.headers.get("x-cache");
    };
    expect(await read("/page")).toBe("MISS");
    expect(await read("/page")).toBe("HIT");
    expect(await read("/page", true)).toBe("BYPASS");
    expect(await read("/page")).toBe("HIT");
    expect(calls).toBe(2);
    await read("/private");
    await read("/private");
    expect(calls).toBe(4);
    cache.purge();
    expect(await read("/page")).toBe("MISS");
    expect(calls).toBe(5);
});
