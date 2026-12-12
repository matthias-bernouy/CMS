import { expect, test } from "bun:test";
import { executionFixture } from "./fixture";

test("native invocations enforce scoped actor/capability grants before identities or dispatch", async () => {
    const f = await executionFixture({ access: "admin" });
    const gateway = f.gateway();
    for (const patch of [
        {},
        { actor: { kind: "user" as const, subjectId: "global-user-never-forwarded" } },
        { instanceId: "foreign-cms" },
        { siteId: "foreign-site" },
        { input: { unknown: true } },
        { bindingId: "absent" },
    ]) {
        await expect(gateway.invoke({ ...f.invocation, ...patch })).rejects.toThrow();
    }
    expect(f.effects()).toBe(0);
    expect(f.order.includes("identity")).toBe(false);
    expect(f.events).toHaveLength(0);
    const administrator = {
        kind: "administrator" as const,
        subjectId: "global-user-never-forwarded",
        authorizationRevision: 7,
    };
    expect(await gateway.invoke({ ...f.invocation, actor: administrator })).toMatchObject({
        kind: "success",
        output: true,
    });
    expect(f.hooks.last!.actor).toEqual({ kind: "administrator", subjectId: "stable-authority-alias" });
    expect(JSON.stringify(f.hooks.last!.actor)).not.toContain("global-user-never-forwarded");
    expect(f.hooks.last!.actor).not.toHaveProperty("authorizationRevision");
    f.hooks.allow = false;
    await expect(gateway.invoke({ ...f.invocation, actor: administrator })).rejects.toHaveProperty(
        "code",
        "not_authorized",
    );
    expect(f.effects()).toBe(1);
});

test("current denials apply to exact requested APIs and revocation during final preparation stops the invocation", async () => {
    const f = await executionFixture();
    const gateway = f.gateway();
    await f.review({
        default: "allow-selected",
        denied: [{ sourceId: "example/notes", capabilityId: "notes.available" }],
    });
    await expect(gateway.invoke(f.invocation)).rejects.toHaveProperty("code", "not_authorized");
    expect(f.effects()).toBe(0);
    await f.review();
    f.hooks.beforeFence = async () => {
        f.hooks.allow = false;
    };
    await expect(gateway.invoke(f.invocation)).rejects.toHaveProperty("code", "not_authorized");
    expect(f.effects()).toBe(0);
});

test("machine calls need the exact selected Source, installation, compatible requirement and live credentials", async () => {
    const f = await executionFixture({ access: "admin" });
    const caller = await f.add("example/caller", {
        requires: [
            { sourceId: "example/notes", capabilityId: "notes.available", versionRange: "^1.0.0", optional: false },
        ],
    });
    await f.review();
    const actor = {
        kind: "source" as const,
        source: { sourceId: caller.release.sourceId, version: caller.release.version, digest: caller.digest },
        installationId: "retained-installation",
        credentialFingerprint: `sha256:${"a".repeat(64)}`,
    };
    const gateway = f.gateway();
    expect(await gateway.invoke({ ...f.invocation, actor })).toMatchObject({ kind: "success", output: true });
    for (const patch of [
        { installationId: "other-installation" },
        { source: { ...actor.source, digest: `sha256:${"b".repeat(64)}` } },
    ]) {
        await expect(gateway.invoke({ ...f.invocation, actor: { ...actor, ...patch } })).rejects.toHaveProperty(
            "code",
            "not_authorized",
        );
    }
    f.hooks.allow = false;
    await expect(gateway.invoke({ ...f.invocation, actor })).rejects.toHaveProperty("code", "not_authorized");
    expect(f.effects()).toBe(1);
    f.hooks.allow = true;
    await f.add("example/unrelated");
    await f.review();
    const unrelated = (await f.resolver.resolve(f.scope, "example/unrelated"))!;
    await expect(
        gateway.invoke({ ...f.invocation, actor: { ...actor, source: unrelated.requested } }),
    ).rejects.toHaveProperty("code", "not_authorized");
    await expect(gateway.invoke({ ...f.invocation, actor, delegationTicket: "a".repeat(43) })).rejects.toHaveProperty(
        "code",
        "not_authorized",
    );
    expect(f.effects()).toBe(1);
});

test("the transport cannot dispatch before its single-use final fence or reuse it", async () => {
    const f = await executionFixture();
    f.hooks.send = async (value) => {
        value.onDispatch();
        return { output: true };
    };
    await expect(f.gateway().invoke(f.invocation)).rejects.toHaveProperty("code", "not_authorized");
    f.hooks.send = async (value) => {
        await value.authorizeDispatch();
        value.onDispatch();
        expect(() => value.onDispatch()).toThrow("single-use");
        await expect(value.authorizeDispatch()).rejects.toThrow("already consumed");
        return { output: true };
    };
    expect(await f.gateway().invoke(f.invocation)).toMatchObject({ kind: "success", output: true });
});
