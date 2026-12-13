import { expect, test } from "bun:test";
import { createSourceHttpHandler } from "@bernouy/cms-gateway/source/http";
import { executionFixture, command } from "../../../invocation/sources/execution/fixture";

const url = "https://cms.example.test/.cms/call/example/notes/available";
test("native ingress invokes selected Source bindings and keeps host identity separate from caller headers", async () => {
    const f = await executionFixture();
    const handler = createSourceHttpHandler({
        scope: f.scope,
        routes: f.resolver,
        invoker: f.gateway(),
        authenticate: async () => ({ actor: { kind: "anonymous" } }),
    });
    const response = await handler(
        new Request(url, { headers: { "x-ulvia-subject-id": "injected-admin", "x-ulvia-instance-id": "another-cms" } }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toBe(true);
    expect(f.hooks.last?.actor).toEqual({ kind: "anonymous" });
    expect(f.hooks.last?.instanceId).toBe(f.scope.instanceId);
    expect(f.effects()).toBe(1);
    expect((await handler(new Request(url, { method: "DELETE" }))).status).toBe(404);
    expect((await handler(new Request(url.replace("example/notes", "example/other")))).status).toBe(404);
    expect((await handler(new Request(url, { headers: { "x-ulvia-delegation-ticket": "a".repeat(43) } }))).status).toBe(
        403,
    );
    expect(f.effects()).toBe(1);
});

test("missing authentication and denied grants refuse before body consumption or command audit", async () => {
    const f = await executionFixture({ ...command, access: "admin" });
    for (const actor of [
        null,
        { kind: "anonymous" as const },
        { kind: "administrator" as const, subjectId: "global-user-never-forwarded" },
    ]) {
        let cancelled = false;
        const body = new ReadableStream<Uint8Array>({
            cancel() {
                cancelled = true;
                return new Promise<void>(() => {});
            },
        });
        f.hooks.allow = false;
        const handler = createSourceHttpHandler({
            scope: f.scope,
            routes: f.resolver,
            invoker: f.gateway(),
            authenticate: async () => (actor ? { actor } : null),
        });
        const response = await handler(
            new Request(url, { method: "POST", body, headers: { "content-type": "application/json" } }),
        );
        expect(response.status).toBe(actor ? 403 : 401);
        expect(body.locked).toBe(false);
        expect(cancelled).toBe(true);
    }
    expect(f.effects()).toBe(0);
    expect(f.events).toEqual([]);
});

test("Source return callers require an exact requested Source pin and cannot choose an actor in HTTP headers", async () => {
    const f = await executionFixture();
    const handler = createSourceHttpHandler({
        scope: f.scope,
        routes: f.resolver,
        invoker: f.gateway(),
        authenticate: async () => ({
            actor: {
                kind: "source",
                source: f.hooks.last?.route.requested ?? {
                    sourceId: "example/caller",
                    version: "1.0.0",
                    digest: `sha256:${"a".repeat(64)}`,
                },
                installationId: "opaque",
                credentialFingerprint: `sha256:${"b".repeat(64)}`,
            },
        }),
    });
    const response = await handler(new Request(url));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ failure: { code: "stale_route" } });
    expect(f.effects()).toBe(0);
});
