import { mock } from "bun:test";
import { routingFixture } from "../../../../packages/platform/gateway/tests/invocation/sources/fixture";
import { sourceFixture } from "../../../../packages/platform/sources/tests/fixture";
import type { SourceGatewayDispatch } from "@bernouy/cms-gateway/source";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { NativeAcceptedInvocations } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/authority/accepted";
export async function witnessFixture() {
    const f = await routingFixture();
    const source = await sourceFixture("ulvia/cms.installations");
    const capability = { ...source.capabilities[0]!, id: "sources.installations.list" };
    await f.add("ulvia/cms.installations", { capabilities: [capability] });
    await f.review();
    const route = (await f.resolver.resolve(f.scope, "ulvia/cms.installations"))!;
    const installed = route.installation.installation;
    let now = Date.parse("2026-12-12T00:00:01Z");
    const accepted = new NativeAcceptedInvocations(() => now);
    const dispatch: SourceGatewayDispatch = {
        ...f.scope,
        sourceId: "ulvia/cms.installations",
        capabilityId: capability.id,
        route,
        actor: { kind: "administrator", subjectId: "verified-alias" },
        input: {},
        requestId: crypto.randomUUID(),
        authorizeDispatch: async () => {},
        onDispatch: mock(() => {}),
    };
    const claims: SourceInvocationClaims = {
        protocol: "ulvia-source-invocation/v1",
        ...f.scope,
        requestId: dispatch.requestId,
        runtimeInstanceId: installed.runtimeInstanceId,
        accountId: installed.accountId,
        installationId: installed.id,
        authorityDigest: route.installation.authorityDigest,
        source: installed.approval.source,
        requested: route.requested,
        capabilityId: capability.id,
        binding: { id: "http", transport: "http" },
        actor: dispatch.actor,
        issuedAt: now / 1000,
        expiresAt: now / 1000 + 30,
    };
    return {
        accepted,
        dispatch,
        claims,
        advance: () => {
            now += 31000;
        },
    };
}
