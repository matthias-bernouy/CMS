import { expect, test } from "bun:test";
import { nativeFormsPrincipal } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/recovery/forms/native/principal";
import { predecessorFormsPrincipal } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/recovery/forms/principal";
import { nativeStateFixture } from "../../../../packages/platform/sources/tests/native/fixture";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";

async function fixture() {
    const f = await nativeStateFixture("ulvia/cms.forms");
    const installed = f.installation;
    const now = Math.floor(Date.now() / 1000);
    const claims: SourceInvocationClaims = {
        protocol: "ulvia-source-invocation/v1",
        instanceId: installed.instanceId,
        siteId: installed.siteId,
        source: installed.approval.source,
        requested: installed.approval.source,
        installationId: installed.id,
        accountId: installed.accountId,
        runtimeInstanceId: installed.runtimeInstanceId,
        authorityDigest: `sha256:${"a".repeat(64)}`,
        requestId: crypto.randomUUID(),
        capabilityId: "forms.submit-v2",
        binding: { id: "http", transport: "http" },
        actor: { kind: "anonymous" },
        issuedAt: now,
        expiresAt: now + 30,
    };
    const principal = nativeFormsPrincipal({
        scope: installed,
        source: installed.approval.source,
        receiver: {
            authorityId: installed.authorityId,
            accountId: installed.accountId,
            runtimeInstanceId: installed.runtimeInstanceId,
            endpoint: installed.endpoint,
        },
    });
    return { claims, installed, principal };
}
test("native Forms preserves browser replay identity without a predecessor connection", async () => {
    const f = await fixture();
    const old = predecessorFormsPrincipal(f.installed.instanceId);
    expect(f.principal({ sourceInvocation: f.claims })).toBe(old({ connectionId: f.installed.id }));
    expect(f.principal({ sourceInvocation: { ...f.claims, actor: { kind: "user", subjectId: "alias" } } })).toBe(
        old({ connectionId: f.installed.id, subjectId: "alias" }),
    );
});
test("Forms machine and delegated principals include their Source ID even when installation IDs are shared", async () => {
    const f = await fixture();
    const origin = {
        source: { sourceId: "example/caller", version: "1.0.0", digest: `sha256:${"b".repeat(64)}` as const },
        installationId: "shared",
        credentialFingerprint: `sha256:${"c".repeat(64)}` as const,
    };
    const a = f.principal({ sourceInvocation: { ...f.claims, actor: { kind: "source", ...origin } } });
    expect(
        f.principal({
            sourceInvocation: {
                ...f.claims,
                actor: {
                    kind: "source",
                    ...origin,
                    source: { ...origin.source, version: "1.1.0" },
                    credentialFingerprint: `sha256:${"d".repeat(64)}`,
                },
            },
        }),
    ).toBe(a);
    expect(
        f.principal({
            sourceInvocation: {
                ...f.claims,
                actor: { kind: "source", ...origin, source: { ...origin.source, sourceId: "example/other" } },
            },
        }),
    ).not.toBe(a);
    const root = { ...origin, requested: f.claims.requested, capabilityId: "root.submit" };
    const delegated = f.principal({
        sourceInvocation: {
            ...f.claims,
            actor: { kind: "user", subjectId: "alias" },
            origin: root,
            rootRequestId: crypto.randomUUID(),
        },
    });
    expect(
        f.principal({
            sourceInvocation: {
                ...f.claims,
                actor: { kind: "user", subjectId: "alias" },
                origin: { ...root, source: { ...root.source, sourceId: "example/other" } },
                rootRequestId: crypto.randomUUID(),
            },
        }),
    ).not.toBe(delegated);
});
test("foreign, malformed and system Forms identities refuse without a connection fallback", async () => {
    const f = await fixture();
    for (const claims of [
        undefined,
        { ...f.claims, instanceId: "foreign" },
        { ...f.claims, siteId: "foreign" },
        { ...f.claims, accountId: "foreign" },
        { ...f.claims, runtimeInstanceId: "foreign" },
        { ...f.claims, actor: { kind: "system" as const, serviceId: "cms-gateway" } },
    ]) {
        expect(() => f.principal({ sourceInvocation: claims, connectionId: f.installed.id })).toThrow();
    }
});
