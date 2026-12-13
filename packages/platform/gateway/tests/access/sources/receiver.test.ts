import { test, expect } from "bun:test";
import { authorityFixture } from "./authority.fixture";
import { sourceTarget } from "cms-gateway/invocation/sources/core/authorization";

test("trusted receiver delegation rechecks exact current root/target grants after ticket expiry without ledger or quota IO", async () => {
    const f = await authorityFixture();
    const lease = (await f.authority.issue(f.issue))!;
    const intent = {
        ...f.scope,
        actor: f.record.actor,
        origin: { ...f.call(lease.ticket).origin, requested: f.root.requested, capabilityId: f.issue.capabilityId },
        target: sourceTarget(f.target),
        capabilityId: "notes.available",
    };
    f.state.now = lease.expiresAt + 1;
    const before = { ...f.counts };
    await f.authority.assertReceiverAuthority(intent);
    expect(f.counts).toEqual(before);
    await expect(f.authority.authorize(f.call(lease.ticket))).rejects.toHaveProperty("code", "not_authorized");
    const after = { ...f.counts };
    for (const patch of [
        { origin: { ...intent.origin, installationId: "other-installation" } },
        { origin: { ...intent.origin, credentialFingerprint: `sha256:${"f".repeat(64)}` } },
        { origin: { ...intent.origin, capabilityId: "not-declared" } },
        { origin: { ...intent.origin, requested: { ...intent.origin.requested, digest: `sha256:${"e".repeat(64)}` } } },
        { target: { ...intent.target, accountId: "other-account" } },
        { instanceId: "other-instance" },
        { siteId: "other-site" },
    ]) {
        await expect(f.authority.assertReceiverAuthority({ ...intent, ...patch })).rejects.toThrow();
    }
    expect(f.counts).toEqual(after);
    f.state.actor = { kind: "user", subjectId: "global-user", authorizationRevision: 4 };
    await expect(f.authority.assertReceiverAuthority(intent)).rejects.toHaveProperty("code", "not_authorized");
    f.state.actor = f.record.actor;
    f.state.credential = null;
    await expect(f.authority.assertReceiverAuthority(intent)).rejects.toHaveProperty("code", "not_authorized");
    expect(f.counts).toEqual(after);
});

test("root and target denials plus grant-time revocation refuse receiver recovery without ledger mutations", async () => {
    for (const sourceId of ["example/notes", "example/target"]) {
        const f = await authorityFixture();
        const intent = {
            ...f.scope,
            actor: f.record.actor,
            origin: {
                ...f.call("a".repeat(43)).origin,
                requested: f.root.requested,
                capabilityId: f.issue.capabilityId,
            },
            target: sourceTarget(f.target),
            capabilityId: "notes.available",
        };
        await f.review({ default: "allow-selected", denied: [{ sourceId, capabilityId: "notes.available" }] });
        await expect(f.authority.assertReceiverAuthority(intent)).rejects.toHaveProperty("code", "not_authorized");
        expect(f.counts).toEqual({ create: 0, get: 0, consume: 0, close: 0 });
    }
    const f = await authorityFixture();
    const intent = {
        ...f.scope,
        actor: f.record.actor,
        origin: { ...f.call("a".repeat(43)).origin, requested: f.root.requested, capabilityId: f.issue.capabilityId },
        target: sourceTarget(f.target),
        capabilityId: "notes.available",
    };
    f.state.afterGrant = async () => {
        f.state.actor = null;
    };
    await expect(f.authority.assertReceiverAuthority(intent)).rejects.toHaveProperty("code", "not_authorized");
    expect(f.counts).toEqual({ create: 0, get: 0, consume: 0, close: 0 });
});
