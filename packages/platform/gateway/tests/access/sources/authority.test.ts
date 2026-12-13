import { expect, test } from "bun:test";
import { authorityFixture } from "./authority.fixture";
import { sourceDelegationHash } from "cms-gateway/access/sources/core/records";

test("native authority stores only a hashed root and grants exact current browser provenance", async () => {
    const f = await authorityFixture();
    const lease = (await f.authority.issue(f.issue))!;
    expect(lease.ticket).toHaveLength(43);
    const record = (await f.store.get({ ...f.scope, hash: sourceDelegationHash(lease.ticket) }, f.state.now))!;
    expect(JSON.stringify(record)).not.toContain(lease.ticket);
    expect(record.target).toMatchObject({
        source: f.root.installation.installation.approval.source,
        authorityId: "ulvia/primary-provider",
    });
    const proof = await f.authority.authorize(f.call(lease.ticket));
    expect(proof.actor).toEqual(f.record.actor);
    expect(proof.origin).toEqual(f.call(lease.ticket).origin);
    expect(proof.rootRequestId).toBe(f.issue.requestId);
    expect(proof.root).toEqual({ requested: f.record.target.requested, capabilityId: f.record.capabilityId });
    await proof.consume(128);
    await expect(proof.consume(1)).rejects.toHaveProperty("code", "not_authorized");
    await f.authority.close({ ...f.scope, ticket: lease.ticket, requestId: f.issue.requestId });
    await expect(proof.assertCurrent()).rejects.toHaveProperty("code", "not_authorized");
    await expect(f.authority.authorize(f.call(lease.ticket))).rejects.toHaveProperty("code", "not_authorized");
});

test("native delegation refuses foreign scopes and wrong Source pins/credentials without consuming quotas", async () => {
    const f = await authorityFixture();
    const lease = (await f.authority.issue(f.issue))!;
    const call = f.call(lease.ticket);
    const reads = f.counts.get;
    await expect(f.authority.authorize({ ...call, instanceId: "foreign-cms" })).rejects.toThrow();
    await expect(f.authority.authorize({ ...call, siteId: "foreign-site" })).rejects.toThrow();
    expect(f.counts.get).toBe(reads);
    for (const patch of [
        { installationId: "another-installation" },
        { source: { ...call.origin.source, digest: `sha256:${"b".repeat(64)}` } },
        { credentialFingerprint: `sha256:${"b".repeat(64)}` },
        { kind: "anonymous" },
    ]) {
        await expect(f.authority.authorize({ ...call, origin: { ...call.origin, ...patch } })).rejects.toThrow();
    }
    expect(f.counts.consume).toBe(0);
});

test("actor revisions, credential rotation, closure during host checks and expiry invalidate local proofs", async () => {
    for (const mode of ["actor", "credential", "closed", "expired"] as const) {
        const f = await authorityFixture();
        const lease = (await f.authority.issue(f.issue))!;
        const proof = await f.authority.authorize(f.call(lease.ticket));
        if (mode === "actor") {
            f.state.actor = { kind: "administrator", subjectId: "global-user", authorizationRevision: 4 };
        }
        if (mode === "credential") {
            f.state.credential = `sha256:${"b".repeat(64)}`;
        }
        if (mode === "expired") {
            f.state.now = lease.expiresAt;
        }
        if (mode === "closed") {
            f.state.afterGrant = async () =>
                f.authority.close({ ...f.scope, ticket: lease.ticket, requestId: f.issue.requestId });
        }
        await expect(proof.consume(1)).rejects.toHaveProperty("code", "not_authorized");
        expect(f.counts.consume).toBe(0);
    }
});

test("delegation quotas are shared across independently prepared proofs and selection changes revoke roots", async () => {
    const f = await authorityFixture();
    const lease = (await f.authority.issue(f.issue))!;
    for (let index = 0; index < 32; index++) {
        await (await f.authority.authorize(f.call(lease.ticket))).consume(1);
    }
    await expect((await f.authority.authorize(f.call(lease.ticket))).consume(1)).rejects.toHaveProperty(
        "code",
        "not_authorized",
    );
    const before = f.counts.consume;
    await f.review();
    await expect(f.authority.authorize(f.call(lease.ticket))).rejects.toHaveProperty("code", "not_authorized");
    expect(f.counts.consume).toBe(before);
});
