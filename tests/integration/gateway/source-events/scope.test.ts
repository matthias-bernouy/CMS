import { expect, test, mock } from "bun:test";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { routingFixture } from "../../../../packages/platform/gateway/tests/invocation/sources/fixture";
import { nativeEventScope } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/recovery/events/native/scope";

async function fixture() {
    const f = await routingFixture();
    const base = await f.add("example/base", {}, false);
    await f.add("example/notes", {
        extends: { sourceId: "example/base", version: base.release.version, digest: base.digest },
        capabilities: [],
    });
    await f.add("example/foreign");
    await f.add("ulvia/cms.events");
    await f.review();
    const source = (await f.resolver.resolve(f.scope, "example/notes"))!;
    const receiver = (await f.resolver.resolve(f.scope, "ulvia/cms.events"))!;
    const installed = receiver.installation.installation;
    const claims: SourceInvocationClaims = {
        protocol: "ulvia-source-invocation/v1",
        ...f.scope,
        requestId: crypto.randomUUID(),
        source: installed.approval.source,
        requested: installed.approval.source,
        runtimeInstanceId: installed.runtimeInstanceId,
        accountId: installed.accountId,
        installationId: installed.id,
        authorityDigest: receiver.installation.authorityDigest,
        capabilityId: "events.publish",
        binding: { id: "http", transport: "http" },
        actor: {
            kind: "source",
            source: source.installation.installation.approval.source,
            installationId: source.installation.installation.id,
            credentialFingerprint: `sha256:${"a".repeat(64)}`,
        },
        issuedAt: 1797033600,
        expiresAt: 1797033630,
    };
    const identities = { resolve: mock(async () => "administrator"), getOrCreate: mock(async () => "alias") };
    const access = nativeEventScope(
        {
            scope: f.scope,
            routes: f.resolver,
            identities,
            inspectActor: async () => ({ kind: "administrator", subjectId: "administrator", authorizationRevision: 1 }),
        },
        installed.authorityId,
    );
    const context = { siteId: f.scope.siteId, providerId: installed.authorityId, sourceInvocation: claims };
    f.reset();
    return { ...f, access, context, identities };
}

test("native Event ownership separates Sources sharing an opaque installation ID and retains exact ancestor ownership", async () => {
    const f = await fixture();
    const own = await f.access.owned(f.context, "example/notes");
    expect(await f.access.owned(f.context, "example/base")).toEqual({ ...own, namespace: "example/base" });
    const foreign = (await f.resolver.resolve(f.scope, "example/foreign"))!;
    expect(foreign.installation.installation.id).toBe(own.installationId);
    await expect(f.access.owned(f.context, "example/foreign")).rejects.toHaveProperty("code", "FORBIDDEN");
    await expect(
        f.access.owned(
            { ...f.context, sourceInvocation: { ...f.context.sourceInvocation, actor: { kind: "anonymous" } } },
            "example/notes",
        ),
    ).rejects.toHaveProperty("code", "FORBIDDEN");
});

test("native Event scope refuses foreign or aggregate context before catalogue, identity or installation IO", async () => {
    const f = await fixture();
    const claims = f.context.sourceInvocation;
    const invalid = [
        { ...f.context, sourceInvocation: undefined },
        { ...f.context, siteId: "foreign" },
        { ...f.context, providerId: "foreign" },
        { ...f.context, sourceInvocation: { ...claims, instanceId: "foreign" } },
        { ...f.context, sourceInvocation: { ...claims, siteId: "foreign" } },
        { ...f.context, sourceInvocation: { ...claims, source: { ...claims.source, sourceId: "example/foreign" } } },
    ];
    for (const context of invalid) {
        await expect(f.access.owned(context, "example/notes")).rejects.toHaveProperty("code", "FORBIDDEN");
    }
    expect(f.calls).toEqual({ metadata: 0, selections: 0, source: 0, installation: 0, authority: 0 });
    expect(f.identities.resolve).not.toHaveBeenCalled();
});
