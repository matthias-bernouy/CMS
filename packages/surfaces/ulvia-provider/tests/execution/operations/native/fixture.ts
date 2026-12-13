import { MemoryProviderOperationStore, ProviderOperationExecutor } from "@bernouy/ulvia-provider";
import type { ProviderOperationRecord, ProviderCapabilityInvocationContext } from "@bernouy/ulvia-provider";
import type { SourceInvocationOrigin, SourceInvocationActor } from "@bernouy/cms-gateway/source/protocol";
import type { SourceReference } from "@bernouy/ulvia-sources";

export const sourceId = "example/jobs";
export const origin = (id = "example/caller"): SourceInvocationOrigin => ({
    source: { sourceId: id, version: "1.0.0", digest: `sha256:${"a".repeat(64)}` },
    installationId: "same-opaque-id",
    credentialFingerprint: `sha256:${"b".repeat(64)}`,
});
export function nativeContext(
    actor: SourceInvocationActor = { kind: "source", ...origin() },
    provenance?: SourceInvocationOrigin,
): ProviderCapabilityInvocationContext {
    const requestId = crypto.randomUUID();
    const source: SourceReference = { sourceId, version: "1.0.0", digest: `sha256:${"c".repeat(64)}` };
    return {
        requestId,
        providerId: "example/stable-authority",
        siteId: "site-a",
        contractVersion: "1.0.0",
        invocation: { contractId: sourceId, instanceId: "cms-a", bindingId: "http" },
        idempotencyKey: "one-command",
        ...(actor.kind === "user" || actor.kind === "administrator" ? { subjectId: actor.subjectId } : {}),
        ...(actor.kind === "source" || provenance ? { sourceInstallationId: "same-opaque-id" } : {}),
        ...(provenance ? { rootRequestId: requestId } : {}),
        sourceInvocation: {
            protocol: "ulvia-source-invocation/v1",
            requestId,
            instanceId: "cms-a",
            siteId: "site-a",
            runtimeInstanceId: "remote-a",
            accountId: "account-a",
            installationId: "target-installation",
            authorityDigest: `sha256:${"d".repeat(64)}`,
            source,
            requested: source,
            capabilityId: "jobs.apply",
            binding: { id: "http", transport: "http" },
            actor,
            ...(provenance
                ? {
                      origin: { ...provenance, requested: provenance.source, capabilityId: "read" },
                      rootRequestId: requestId,
                  }
                : {}),
            issuedAt: 100,
            expiresAt: 120,
        },
    };
}
export class HeldStore extends MemoryProviderOperationStore {
    lookups = 0;
    override async createOrGet(record: ProviderOperationRecord) {
        this.lookups++;
        return super.createOrGet(record);
    }
    override async claim() {
        return false;
    }
}
export function operationFixture() {
    const store = new HeldStore();
    const executor = new ProviderOperationExecutor(store);
    const enqueue = (context: ProviderCapabilityInvocationContext) =>
        executor.enqueue(sourceId, "jobs.apply", { value: "private-input" }, context);
    return { store, executor, enqueue };
}
