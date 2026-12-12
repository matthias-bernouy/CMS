import type { CompiledSource, SourceRuntimeOptions } from "@bernouy/ulvia-sdk/runtime";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { verifySourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type {
    SourceInstallation,
    SourceScope,
    StoredSourceInstallation,
    SourceInstallationReference,
} from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { sha256Digest } from "@bernouy/binary-media";

export async function sourceRuntimeFixture<Dependencies>(
    build: CompiledSource<Dependencies>,
    secret: string,
    scope: SourceScope = { instanceId: "instance:source", siteId: "site-source" },
) {
    let clock = Math.floor(Date.now() / 1000);
    const now = new Date(clock * 1000).toISOString();
    const pin = {
        sourceId: build.source.release.sourceId,
        version: build.source.release.version,
        digest: build.source.digest,
    };
    let current: StoredSourceInstallation;
    const set = async (installation: SourceInstallation) => {
        current = deepFreeze({
            installation: structuredClone(installation),
            revision: 1,
            authorityDigest: await sha256Digest(new TextEncoder().encode(canonicalizeIJson(installation))),
        });
    };
    await set({
        format: "ulvia-source-installation/v1",
        ...scope,
        id: "retained-installation",
        authorityId: "example/retained-authority",
        runtimeInstanceId: "runtime:source",
        accountId: "runtime-account",
        endpoint: build.source.release.connection!.endpoint.allowedOrigins[0]!,
        credentialRef: "${SOURCE_FORWARD_TOKEN}",
        configuration: {},
        status: "enabled",
        approval: { source: pin, approvedAt: now, approvedBy: "administrator" },
        createdAt: now,
        updatedAt: now,
    });
    const reads = { full: 0, metadata: 0 };
    const matches = (reference: SourceInstallationReference) =>
        reference.instanceId === scope.instanceId &&
        reference.siteId === scope.siteId &&
        reference.sourceId === current.installation.approval.source.sourceId &&
        reference.installationId === current.installation.id;
    const options: SourceRuntimeOptions = {
        scope: {
            ...scope,
            authorityId: current!.installation.authorityId,
            runtimeInstanceId: "runtime:source",
            accountId: "runtime-account",
        },
        installations: {
            get: async (reference) => {
                reads.full++;
                return matches(reference) ? current : null;
            },
            authorityState: async (references) => {
                reads.metadata++;
                return references.map((reference) => ({
                    reference,
                    authorityDigest: matches(reference) ? current.authorityDigest : null,
                    revision: matches(reference) ? current.revision : null,
                }));
            },
        },
        authenticate: async (request) =>
            verifySourceInvocationToken(request.headers.get("authorization")!.slice(7), secret, clock),
        authorize: async () => true,
        nowSeconds: () => clock,
    };
    return {
        options,
        reads,
        pin,
        set,
        current: () => current,
        setClock(value: number) {
            clock = value;
        },
        reference(id: string) {
            const source = [build.source, ...build.dependencies].find(({ release }) => release.sourceId === id);
            return source
                ? { sourceId: id, version: source.release.version, digest: source.digest }
                : { ...pin, sourceId: id };
        },
        claims(capabilityId: string, patch: Partial<SourceInvocationClaims> = {}): SourceInvocationClaims {
            return {
                protocol: "ulvia-source-invocation/v1",
                requestId: crypto.randomUUID(),
                ...scope,
                runtimeInstanceId: options.scope.runtimeInstanceId,
                accountId: options.scope.accountId,
                installationId: current.installation.id,
                authorityDigest: current.authorityDigest,
                source: pin,
                requested: pin,
                capabilityId,
                binding: { id: "http", transport: "http" },
                actor: { kind: "anonymous" },
                issuedAt: clock,
                expiresAt: clock + 20,
                ...patch,
            };
        },
    };
}
