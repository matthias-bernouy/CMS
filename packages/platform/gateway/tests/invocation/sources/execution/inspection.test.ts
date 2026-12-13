import { test, expect } from "bun:test";
import { executionFixture } from "./fixture";
import { sourceTarget } from "cms-gateway/invocation/sources/core/authorization";

test("trusted receiver authority checks current keyed-command grants without receipt framing, identities, audit or dispatch", async () => {
    const f = await executionFixture({
        access: "admin",
        behavior: { effect: "command", execution: "sync", sensitive: true, idempotency: "keyed" },
    });
    const gateway = f.gateway();
    const route = (await f.resolver.resolve(f.scope, f.invocation.sourceId))!;
    const request = {
        ...f.scope,
        sourceId: f.invocation.sourceId,
        capabilityId: f.invocation.capabilityId,
        actor: { kind: "administrator" as const, subjectId: "global-user-never-forwarded" },
        expectedTarget: sourceTarget(route),
    };
    await gateway.assertCapabilityAuthority(request);
    expect(f.order).toEqual(["authorize"]);
    expect(f.events).toHaveLength(0);
    expect(f.effects()).toBe(0);
    await expect(gateway.invoke({ ...f.invocation, actor: request.actor })).rejects.toHaveProperty(
        "code",
        "invalid_input",
    );
    expect(f.effects()).toBe(0);
    f.hooks.allow = false;
    await expect(gateway.assertCapabilityAuthority(request)).rejects.toHaveProperty("code", "not_authorized");
    f.hooks.allow = true;
    await f.review({
        default: "allow-selected",
        denied: [{ sourceId: request.sourceId, capabilityId: request.capabilityId }],
    });
    await expect(gateway.assertCapabilityAuthority(request)).rejects.toHaveProperty("code", "not_authorized");
    expect(f.events).toHaveLength(0);
    expect(f.order).not.toContain("identity");
});

test("authority inspection requires an exact scoped target and cannot accept invocation, delegated or accessor fields", async () => {
    const f = await executionFixture();
    const gateway = f.gateway();
    const route = (await f.resolver.resolve(f.scope, f.invocation.sourceId))!;
    const request = {
        ...f.scope,
        sourceId: f.invocation.sourceId,
        capabilityId: f.invocation.capabilityId,
        actor: f.invocation.actor,
        expectedTarget: sourceTarget(route),
    };
    let evaluated = false;
    for (const invalid of [
        { ...request, instanceId: "other-instance" },
        { ...request, siteId: "other-site" },
        { ...request, expectedTarget: undefined },
        { ...request, expectedTarget: { ...request.expectedTarget, installationId: "other-installation" } },
        { ...request, idempotencyKey: "not-an-invocation" },
        { ...request, input: {} },
        { ...request, delegationTicket: "a".repeat(43) },
        {
            ...request,
            get unknown() {
                evaluated = true;
                return true;
            },
        },
    ]) {
        await expect(gateway.assertCapabilityAuthority(invalid as never)).rejects.toThrow();
    }
    expect(evaluated).toBe(false);
    expect(f.order).toEqual([]);
    expect(f.effects()).toBe(0);
    expect(f.events).toHaveLength(0);
});
