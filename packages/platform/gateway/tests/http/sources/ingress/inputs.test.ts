import { expect, test } from "bun:test";
import { createSourceHttpHandler } from "@bernouy/cms-gateway/source/http";
import { executionFixture, command } from "../../../invocation/sources/execution/fixture";

const url = "https://cms.test/.cms/call/example/notes/available";
const patch = {
    ...command,
    input: { type: "object", properties: { text: { type: "string", maxLength: 8 } }, required: ["text"] },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "POST",
            path: "/available",
            input: { body: true },
            response: { successStatuses: [200], contentTypes: ["application/json"], errorStatuses: {} },
        },
    ],
};
test("native HTTP validates bound JSON and rejects duplicate/unknown fields before command audit or effects", async () => {
    const f = await executionFixture(patch);
    const handler = createSourceHttpHandler({
        scope: f.scope,
        routes: f.resolver,
        invoker: f.gateway(),
        authenticate: async () => ({ actor: { kind: "anonymous" } }),
    });
    for (const body of [
        '{"text":"ok","text":"bad"}',
        '{"text":"ok","unknown":true}',
        '{"text":"too long value"}',
        "{}",
        "[]",
    ]) {
        const request = new Request(url, { method: "POST", body, headers: { "content-type": "application/json" } });
        expect((await handler(request)).status).toBe(400);
        expect(request.body!.locked).toBe(false);
    }
    expect(f.effects()).toBe(0);
    expect(f.events).toEqual([]);
    const response = await handler(
        new Request(url, { method: "POST", body: '{"text":"ok"}', headers: { "content-type": "application/json" } }),
    );
    expect(response.status).toBe(200);
    expect(f.hooks.last?.input).toEqual({ text: "ok" });
    expect(f.events.map(({ stage }) => stage)).toEqual(["started", "completed"]);
});

test("approval changes while reading HTTP input refuse without command audit or dispatch", async () => {
    const f = await executionFixture(patch);
    const handler = createSourceHttpHandler({
        scope: f.scope,
        routes: f.resolver,
        invoker: f.gateway(),
        authenticate: async () => ({ actor: { kind: "anonymous" } }),
    });
    const body = new ReadableStream<Uint8Array>(
        {
            pull(controller) {
                expect(f.order).toContain("authorize");
                f.replaceRow("example/notes", (row) => ({
                    ...row,
                    revision: row.revision + 1,
                    installation: { ...row.installation, status: "disabled" },
                }));
                controller.enqueue(new TextEncoder().encode('{"text":"ok"}'));
                controller.close();
            },
        },
        { highWaterMark: 0 },
    );
    expect(
        (await handler(new Request(url, { method: "POST", body, headers: { "content-type": "application/json" } })))
            .status,
    ).toBe(503);
    expect(body.locked).toBe(false);
    expect(f.effects()).toBe(0);
    expect(f.events).toEqual([]);
});

test("native HTTP snapshots host identity before asynchronous route IO", async () => {
    const f = await executionFixture();
    const actor = { kind: "administrator" as const, subjectId: "global-user-never-forwarded" };
    const handler = createSourceHttpHandler({
        scope: f.scope,
        routes: {
            resolve: async (scope, id) => {
                actor.subjectId = "changed-after-authentication";
                return f.resolver.resolve(scope, id);
            },
            isCurrent: (route) => f.resolver.isCurrent(route),
        },
        invoker: f.gateway(),
        authenticate: async () => ({ actor }),
    });
    expect((await handler(new Request(url))).status).toBe(200);
    expect(f.hooks.last?.actor).toEqual({ kind: "administrator", subjectId: "stable-authority-alias" });
    expect(f.effects()).toBe(1);
});

test("native JSON preparation expires and releases a stalled body without awaiting its cancellation hook", async () => {
    const f = await executionFixture(patch);
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
        cancel() {
            cancelled = true;
            return new Promise<void>(() => {});
        },
    });
    const handler = createSourceHttpHandler({
        scope: f.scope,
        routes: f.resolver,
        invoker: f.gateway(),
        authenticate: async () => ({ actor: { kind: "anonymous" } }),
        jsonBodyTimeoutMs: 5,
    });
    const response = await handler(
        new Request(url, { method: "POST", body, headers: { "content-type": "application/json" } }),
    );
    expect(response.status).toBe(408);
    expect(await response.json()).toMatchObject({ failure: { code: "request_timeout", retryable: false } });
    expect(cancelled).toBe(true);
    expect(body.locked).toBe(false);
    expect(f.effects()).toBe(0);
    expect(f.events).toEqual([]);
});
