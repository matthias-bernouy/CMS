import { expect, test } from "bun:test";
import { sourceDelegationHash } from "@bernouy/cms-gateway/source/delegation";
import { delegatedExecutionFixture } from "./fixture";
import { sourceFixture } from "../../../../../../sources/tests/fixture";

test("native invocations restore browser authority with signed origin, a bounded lease and no recursive ticket", async () => {
    const f = await delegatedExecutionFixture();
    expect(await f.gateway.invoke(f.invocation)).toMatchObject({ kind: "success", output: true });
    const root = f.root();
    const target = f.target()!;
    expect(root.delegation!.ticket).toHaveLength(43);
    expect(target.delegation).toBeUndefined();
    expect(target.actor).toEqual({ kind: "administrator", subjectId: "stable-browser-alias" });
    expect(target.origin).toEqual({
        ...f.call(root.delegation!.ticket).origin,
        requested: root.route.requested,
        capabilityId: root.capabilityId,
    });
    expect(target.rootRequestId).toBe(root.requestId);
    expect(target.leaseExpiresAt).toBe(root.delegation!.expiresAt);
    expect(f.effects()).toBe(1);
    expect(
        await f.store.get({ ...f.scope, hash: sourceDelegationHash(root.delegation!.ticket) }, f.state.now),
    ).toBeNull();
    expect(f.counts.close).toBe(1);
});

test("a root actor revision changing during child preparation refuses before quota use or effects", async () => {
    const f = await delegatedExecutionFixture();
    f.hooks.beforeTargetFence = async () => {
        f.state.actor = { kind: "administrator", subjectId: "global-user", authorizationRevision: 4 };
    };
    await expect(f.gateway.invoke(f.invocation)).rejects.toHaveProperty("code", "not_authorized");
    expect(f.effects()).toBe(0);
    expect(f.counts.consume).toBe(0);
    expect(f.counts.close).toBe(1);
});

test("delegated command audit keeps the authenticated Source origin and original browser request", async () => {
    const base = (await sourceFixture()).capabilities[0]!;
    const capability = {
        ...base,
        behavior: { effect: "command", execution: "sync", sensitive: true, idempotency: "natural" },
        bindings: base.bindings.map((binding) => ({ ...binding, method: "POST" })),
    };
    const f = await delegatedExecutionFixture(
        {
            capabilities: [capability],
            delegation: {
                sources: ["*"],
                allow: [{ sourceId: "example/target", capabilityId: "notes.available", effect: "command" }],
            },
        },
        { capabilities: [capability] },
    );
    expect(await f.gateway.invoke(f.invocation)).toMatchObject({ kind: "success", output: true });
    expect(f.events.map(({ stage }) => stage)).toEqual(["started", "started", "completed", "completed"]);
    const child = f.events.find(({ requested }) => requested.sourceId === "example/target")!;
    expect(child.actor).toEqual(f.record.actor);
    expect(child.origin).toEqual(f.target()!.origin);
    expect(child.rootRequestId).toBe(f.root().requestId);
    expect(f.effects()).toBe(1);
});
