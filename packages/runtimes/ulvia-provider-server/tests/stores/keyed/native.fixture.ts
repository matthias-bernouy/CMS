import type { KeyedExecution } from "@bernouy/ulvia-sdk/runtime";
import type { SourceInvocationActor, SourceInvocationOrigin } from "@bernouy/cms-gateway/source/protocol";
import { invocation } from "./fixture";

export const origin = (sourceId = "example/caller"): SourceInvocationOrigin => ({
    source: { sourceId, version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
    installationId: "same-opaque-id",
    credentialFingerprint: `sha256:${"b".repeat(64)}`,
});

export function nativeInvocation(
    actor: SourceInvocationActor = { kind: "administrator", subjectId: "admin-a" },
    provenance?: SourceInvocationOrigin,
): KeyedExecution {
    const base = invocation();
    const { actorKind: _, subjectId: _subject, ...context } = base.context;
    return {
        ...base,
        context: {
            ...context,
            ...(actor.kind === "user" || actor.kind === "administrator" ? { subjectId: actor.subjectId } : {}),
            ...(actor.kind === "system" ? { systemServiceId: actor.serviceId } : {}),
            ...(actor.kind === "source" || provenance
                ? { sourceInstallationId: (provenance ?? (actor as SourceInvocationOrigin)).installationId }
                : {}),
            ...(provenance ? { rootRequestId: "11111111-1111-4111-8111-111111111111" } : {}),
            sourceInvocation: {
                protocol: "ulvia-source-invocation/v1",
                requestId: context.requestId,
                instanceId: base.instanceId,
                siteId: base.siteId,
                runtimeInstanceId: "remote-runtime",
                accountId: "remote-account",
                installationId: "target-installation",
                authorityDigest: `sha256:${"c".repeat(64)}`,
                source: { sourceId: base.contractId, version: base.version, digest: `sha256:${"d".repeat(64)}` },
                requested: { sourceId: base.contractId, version: base.version, digest: `sha256:${"d".repeat(64)}` },
                capabilityId: base.capabilityId,
                binding: { id: "http", transport: "http" },
                actor,
                ...(provenance
                    ? {
                          origin: { ...provenance, requested: provenance.source, capabilityId: "read" },
                          rootRequestId: "11111111-1111-4111-8111-111111111111",
                      }
                    : {}),
                issuedAt: 100,
                expiresAt: 120,
            },
        },
    };
}
