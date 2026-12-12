import { expect, test } from "bun:test";
import { prepareSourceInvocationVerifier } from "@bernouy/cms-gateway/source/protocol";
import { sourceGraphFixture } from "../../../../sources/tests/graphFixture";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { sourceFixture, emptyReader } from "../../../../sources/tests/fixture";
import { invocationFixture, stored, NOW } from "./fixture";

test("native target checks exact Source authority without API/Provider projections or per-call metadata reads", async () => {
    const f = await invocationFixture();
    let reads = 0;
    const verifier = await prepareSourceInvocationVerifier(
        f.source,
        {
            get: async () => {
                reads++;
                return null;
            },
        },
        f.scope,
    );
    for (let index = 0; index < 3; index++) {
        const target = verifier.check(f.claims, f.current, NOW);
        expect(target.owner).toEqual(f.claims.source);
        expect(target.installation.authorityId).toBe("ulvia/primary-provider");
    }
    expect(reads).toBe(0);
    expect(
        verifier.check(
            f.claims,
            { ...f.current, revision: 2, observation: { observedAt: "2026-12-12T00:00:00Z", report: f.report } },
            NOW,
        ).claims,
    ).toEqual(f.claims);
});

test("foreign scopes, pins, account, audience, binding and changed approvals refuse before execution", async () => {
    const f = await invocationFixture();
    const verifier = await prepareSourceInvocationVerifier(f.source, { get: async () => null }, f.scope);
    for (const patch of [
        { instanceId: "foreign" },
        { siteId: "foreign" },
        { runtimeInstanceId: "foreign" },
        { accountId: "foreign" },
        { installationId: "foreign" },
        { authorityDigest: `sha256:${"b".repeat(64)}` },
        { source: { ...f.claims.source, sourceId: "example/foreign" } },
        { source: { ...f.claims.source, digest: `sha256:${"b".repeat(64)}` } },
        { requested: { ...f.claims.requested, version: "1.0.1" } },
        { capabilityId: "notes.absent" },
        { binding: { id: "absent", transport: "http" } },
    ]) {
        if (!("installationId" in patch) && !("authorityDigest" in patch)) {
            expect(() => verifier.checkClaims({ ...f.claims, ...patch }, NOW)).toThrow();
        }
        expect(() => verifier.check({ ...f.claims, ...patch }, f.current, NOW)).toThrow();
    }
    for (const patch of [
        { instanceId: "foreign" },
        { siteId: "foreign" },
        { accountId: "foreign" },
        { runtimeInstanceId: "foreign" },
        { authorityId: "example/foreign" },
        { id: "foreign" },
        { credentialRef: "${ROTATED_FORWARD}" },
        { status: "disabled" as const },
        { status: "revoked" as const },
        {
            approval: { ...f.installation.approval, approvedAt: "2026-12-12T00:00:01Z" },
            updatedAt: "2026-12-12T00:00:01Z",
        },
    ]) {
        expect(() => verifier.check(f.claims, stored({ ...f.installation, ...patch }), NOW)).toThrow();
    }
    expect(() => verifier.check(f.claims, f.current, NOW + 36)).toThrow("Expired");
    expect(() => verifier.check(f.claims, { ...f.current, revision: 0 }, NOW)).toThrow();
    expect(() =>
        verifier.check(f.claims, { ...f.current, authorityDigest: `sha256:${"b".repeat(64)}` }, NOW),
    ).toThrow();
});

test("native parent calls retain exact declaring owners and cannot call capabilities introduced by descendants", async () => {
    const f = await invocationFixture();
    const graph = await sourceGraphFixture();
    const source = graph.leaf;
    const pin = { sourceId: source.release.sourceId, version: source.release.version, digest: source.digest };
    const current = stored({ ...f.installation, approval: { ...f.installation.approval, source: pin } });
    let reads = 0;
    const verifier = await prepareSourceInvocationVerifier(
        source,
        {
            get: async (id, version) => {
                reads++;
                return graph.reader.get(id, version);
            },
        },
        f.scope,
    );
    expect(reads).toBe(2);
    const base = graph.sources[0]!;
    const basePin = { sourceId: base.release.sourceId, version: base.release.version, digest: base.digest };
    const claims = {
        ...f.claims,
        source: pin,
        requested: basePin,
        capabilityId: "notes.base",
        authorityDigest: current.authorityDigest,
    };
    expect(verifier.check(claims, current, NOW).owner).toEqual(basePin);
    expect(() => verifier.check({ ...claims, capabilityId: "notes.leaf" }, current, NOW)).toThrow("exact requested");
    expect(() => verifier.check({ ...claims, requested: { ...basePin, digest: pin.digest } }, current, NOW)).toThrow();
    expect(verifier.check({ ...claims, requested: pin }, current, NOW).owner).toEqual(basePin);
    expect(reads).toBe(2);
});

test("receiver host scope is captured before ancestor IO and old Provider authority aliases are rejected", async () => {
    const f = await invocationFixture();
    const scope = { ...f.scope };
    const preparing = prepareSourceInvocationVerifier(f.source, { get: async () => null }, scope);
    scope.accountId = "foreign";
    expect((await preparing).check(f.claims, f.current, NOW).claims).toEqual(f.claims);
    await expect(
        prepareSourceInvocationVerifier(
            f.source,
            {
                get: async () => {
                    throw new Error("unexpected read");
                },
            },
            { ...f.scope, providerId: f.scope.authorityId } as never,
        ),
    ).rejects.toThrow("fields");
});

test("target validation enforces basic browser access without claiming machine/system authorization", async () => {
    const f = await invocationFixture();
    const input = await sourceFixture();
    for (const access of ["authenticated", "admin"] as const) {
        const source = await admitSourceRelease(
            { ...input, capabilities: input.capabilities.map((cap) => ({ ...cap, access })) },
            emptyReader,
        );
        const pin = { sourceId: source.release.sourceId, version: source.release.version, digest: source.digest };
        const current = stored({ ...f.installation, approval: { ...f.installation.approval, source: pin } });
        const claims = { ...f.claims, source: pin, requested: pin, authorityDigest: current.authorityDigest };
        const verifier = await prepareSourceInvocationVerifier(source, emptyReader, f.scope);
        expect(() => verifier.check(claims, current, NOW)).toThrow("access level");
        if (access === "admin") {
            expect(() =>
                verifier.check({ ...claims, actor: { kind: "user", subjectId: "user-alias" } }, current, NOW),
            ).toThrow("access level");
        }
        expect(
            verifier.check({ ...claims, actor: { kind: "administrator", subjectId: "admin-alias" } }, current, NOW)
                .capability.access,
        ).toBe(access);
    }
});
