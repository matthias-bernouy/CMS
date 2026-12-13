import { expect, test } from "bun:test";
import { createSourceHttpHandler } from "@bernouy/cms-gateway/source/http";
import { executionFixture, command } from "../../../invocation/sources/execution/fixture";

const url = "https://cms.test/.cms/call/example/notes/available";
const response = { successStatuses: [200], contentTypes: ["application/octet-stream"], errorStatuses: {} };
test("native binary HEAD uses its admitted GET exposure and cancels an unwanted upstream without waiting", async () => {
    const f = await executionFixture({
        output: { type: "binary", maxBytes: 8 },
        bindings: [{ id: "http", transport: "http", method: "GET", path: "/available", response }],
    });
    let cancelled = false;
    const upstream = new ReadableStream<Uint8Array>({
        cancel() {
            cancelled = true;
            return new Promise<void>(() => {});
        },
    });
    f.hooks.send = async (request) => {
        expect(request.metadataOnly).toBe(true);
        await request.authorizeDispatch();
        request.onDispatch();
        return { stream: upstream, contentType: "application/octet-stream", contentLength: 4, status: 200 };
    };
    const handler = createSourceHttpHandler({
        scope: f.scope,
        routes: f.resolver,
        invoker: f.gateway(),
        authenticate: async () => ({ actor: { kind: "anonymous" } }),
    });
    const head = await handler(new Request(url, { method: "HEAD" }));
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
    expect(head.headers.get("content-length")).toBe("4");
    expect(cancelled).toBe(true);
    expect(upstream.locked).toBe(false);
    f.hooks.allow = false;
    const refused = await handler(new Request(url, { method: "HEAD" }));
    expect(refused.status).toBe(403);
    expect(refused.body).toBeNull();
    expect(refused.headers.get("x-ulvia-error-code")).toBe("not_authorized");
});

test("native binary inputs reject non-decimal lengths before dispatch and preserve reader ownership", async () => {
    const f = await executionFixture({
        ...command,
        input: { type: "object", properties: { file: { type: "binary", maxBytes: 8 } }, required: ["file"] },
        bindings: [
            {
                id: "http",
                transport: "http",
                method: "POST",
                path: "/available",
                input: { body: { binaryProperty: "file" } },
                response: { ...response, contentTypes: ["application/json"] },
            },
        ],
    });
    const handler = createSourceHttpHandler({
        scope: f.scope,
        routes: f.resolver,
        invoker: f.gateway(),
        authenticate: async () => ({ actor: { kind: "anonymous" } }),
    });
    for (const length of ["", "0x4", "1e0", "-1", "1.5", "9007199254740992"]) {
        const request = new Request(url, { method: "POST", body: "data", headers: { "content-length": length } });
        expect((await handler(request)).status).toBe(400);
        expect(request.body!.locked).toBe(false);
    }
    expect(f.effects()).toBe(0);
});

test.each([
    ["public", false, "anonymous", false, "public, immutable"],
    ["public", true, "anonymous", false, "private, no-store"],
    ["public", false, "user", false, "private, no-store"],
    ["public", false, "anonymous", true, "private, no-store"],
    ["authenticated", false, "user", false, "private, no-store"],
] as const)(
    "native binary caching follows selected policy and trusted actor: %s %s %s %s",
    async (access, sensitive, kind, authenticated, policy) => {
        const f = await executionFixture({
            access,
            behavior: { effect: "query", execution: "sync", sensitive },
            output: { type: "binary", maxBytes: 8 },
            bindings: [{ id: "http", transport: "http", method: "GET", path: "/available", response }],
        });
        f.hooks.send = async (value) => {
            await value.authorizeDispatch();
            value.onDispatch();
            return {
                stream: new Response("svg").body!,
                contentType: "application/octet-stream",
                responseHeaders: { etag: '"v1"', "cache-control": "public, immutable" },
            };
        };
        const handler = createSourceHttpHandler({
            scope: f.scope,
            routes: f.resolver,
            invoker: f.gateway(),
            authenticate: async () => ({
                actor: kind === "anonymous" ? { kind } : { kind, subjectId: "global-user-never-forwarded" },
            }),
        });
        const result = await handler(
            new Request(url, { headers: authenticated ? { authorization: "Bearer example" } : {} }),
        );
        expect(result.status).toBe(200);
        expect(result.headers.get("cache-control")).toBe(policy);
        expect(result.headers.get("etag")).toBe('"v1"');
        expect(await result.text()).toBe("svg");
    },
);
