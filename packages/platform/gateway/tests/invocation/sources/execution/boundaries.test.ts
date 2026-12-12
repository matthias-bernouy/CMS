import { expect, test } from "bun:test";
import { executionFixture } from "./fixture";

test("caller JSON, actors and host ports are captured before asynchronous route IO", async () => {
    const f = await executionFixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const routes = {
        resolve: async () => {
            await gate;
            return f.resolver.resolve(f.scope, "example/notes");
        },
        isCurrent: f.resolver.isCurrent.bind(f.resolver),
    };
    const options = { ...f.options, routes };
    const gateway = f.gateway(options);
    const input: Record<string, unknown> = {};
    const actor = { kind: "user" as const, subjectId: "global-user-never-forwarded" };
    const pending = gateway.invoke({ ...f.invocation, input, actor });
    input.changed = true;
    actor.subjectId = "forged-after-await";
    options.authorize = async () => false;
    routes.resolve = async () => null;
    release();
    expect(await pending).toMatchObject({ kind: "success", output: true });
    expect(f.hooks.last!.input).toEqual({});
    expect(f.hooks.last!.actor).toEqual({ kind: "user", subjectId: "stable-authority-alias" });
});

test("invalid metadata and foreign scopes refuse before route, identity or audit IO", async () => {
    const f = await executionFixture();
    const gateway = f.gateway();
    f.reset();
    let reads = 0;
    const accessor = {
        ...f.invocation,
        get input() {
            reads++;
            return {};
        },
    };
    for (const value of [
        accessor,
        { ...f.invocation, instanceId: "foreign-cms" },
        { ...f.invocation, actor: { kind: "anonymous", subjectId: "forged" } },
        { ...f.invocation, input: { value: Number.NaN } },
        { ...f.invocation, trace: { traceId: "bad" } },
        { ...f.invocation, idempotencyKey: "bad key" },
        { ...f.invocation, actorCredential: { kind: "bearer", token: "" } },
    ]) {
        await expect(gateway.invoke(value as never)).rejects.toThrow();
    }
    const { input: _, ...probe } = f.invocation;
    await expect(
        gateway.assertAuthorized({
            ...probe,
            get sourceId() {
                reads++;
                return "example/notes";
            },
        }),
    ).rejects.toThrow();
    expect(reads).toBe(0);
    expect(f.calls).toEqual({ metadata: 0, selections: 0, installation: 0, authority: 0, source: 0 });
    expect(f.order).toHaveLength(0);
    expect(f.events).toHaveLength(0);
});

test("a warm native invocation performs only bounded current metadata and installation reads", async () => {
    const f = await executionFixture();
    await f.resolver.resolve(f.scope, "example/notes");
    f.reset();
    expect(await f.gateway().invoke(f.invocation)).toMatchObject({ kind: "success", output: true });
    expect(f.calls).toEqual({ metadata: 5, selections: 0, installation: 1, authority: 4, source: 0 });
    expect(f.order.filter((value) => value === "authorize")).toHaveLength(3);
});
