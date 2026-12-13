import { mock } from "bun:test";
import { routingFixture } from "../../../../packages/platform/gateway/tests/invocation/sources/fixture";
import { createScopedSourceCaller } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources/caller";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import type { SourceCredentialState } from "@bernouy/cms-gateway/source/credentials";
import type { SourceGatewayInvocation } from "@bernouy/cms-gateway/source";

export async function sourceCallerFixture() {
    const f = await routingFixture();
    await f.add("example/notes");
    await f.review();
    const row = (await f.resolver.resolve(f.scope, "example/notes"))!.installation;
    const identity = {
        ...f.scope,
        sourceId: "example/notes",
        installationId: row.installation.id,
        direction: "return" as const,
        credentialRef: row.installation.gatewayCredentialRef!,
    };
    let credential: SourceCredentialState | null = {
        format: "ulvia-source-credential/v1",
        revision: 1,
        identity,
        status: "active",
        fingerprint: `sha256:${"b".repeat(64)}`,
        keyId: "return-key",
        createdAt: "2026-12-12T00:00:00Z",
        updatedAt: "2026-12-12T00:00:00Z",
    };
    let now = Date.parse("2026-12-12T00:00:01Z");
    const claims: SourceInvocationClaims = {
        protocol: "ulvia-source-invocation/v1",
        ...f.scope,
        requestId: crypto.randomUUID(),
        runtimeInstanceId: row.installation.runtimeInstanceId,
        accountId: row.installation.accountId,
        installationId: row.installation.id,
        authorityDigest: row.authorityDigest,
        source: row.installation.approval.source,
        requested: row.installation.approval.source,
        capabilityId: "notes.available",
        binding: { id: "http", transport: "http" },
        actor: { kind: "anonymous" },
        issuedAt: now / 1000,
        expiresAt: now / 1000 + 20,
        delegation: { ticket: "t".repeat(43), expiresAt: now + 10_000 },
        eventCausation: ["c".repeat(64)],
    };
    const hooks: { state?: () => Promise<void> } = {};
    const state = mock(async () => {
        await hooks.state?.();
        return credential;
    });
    const invoke = mock(async (_value: SourceGatewayInvocation) => ({
        kind: "success" as const,
        requestId: crypto.randomUUID(),
        output: { ready: true },
    }));
    const authorize = mock(async (_value: Omit<SourceGatewayInvocation, "input">) => {});
    const caller = createScopedSourceCaller({
        scope: f.scope,
        sourceId: "example/notes",
        routes: f.resolver,
        invoker: { invoke, assertAuthorized: authorize },
        credentials: { state },
        now: () => now,
    });
    f.reset();
    return {
        ...f,
        caller,
        claims,
        state,
        invoke,
        authorize,
        hooks,
        setCredential(value: SourceCredentialState | null) {
            credential = value;
        },
        credential: () => credential!,
        setClock(value: number) {
            now = value;
        },
        now: () => now,
    };
}
