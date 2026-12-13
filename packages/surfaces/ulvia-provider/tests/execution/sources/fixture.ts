import type { CompiledSource, SourceRuntimeOptions } from "@bernouy/ulvia-sdk/runtime";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import { verifySourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";
import type { SourceScope, SourceInstallation, SourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { createHash } from "node:crypto";

export async function officialSourceFixture<Dependencies>(
    build: CompiledSource<Dependencies>,
    secret: string,
    scope: SourceScope,
) {
    const clock = Math.floor(Date.now() / 1000);
    const now = new Date(clock * 1000).toISOString();
    const pin = {
        sourceId: build.source.release.sourceId,
        version: build.source.release.version,
        digest: build.source.digest,
    };
    const installation: SourceInstallation = {
        format: "ulvia-source-installation/v1",
        ...scope,
        id: "source-installation",
        authorityId: "ulvia/primary-provider",
        accountId: "content-account",
        runtimeInstanceId: "runtime:content",
        endpoint: build.source.release.connection!.endpoint.allowedOrigins[0]!,
        credentialRef: "${CONTENT_FORWARD_TOKEN}",
        configuration: {},
        status: "enabled",
        approval: { source: pin, approvedAt: now, approvedBy: "administrator" },
        createdAt: now,
        updatedAt: now,
    };
    const authorityDigest = `sha256:${createHash("sha256").update(canonicalizeIJson(installation)).digest("hex")}`;
    const reads = { full: 0, metadata: 0 };
    const matches = (ref: SourceInstallationReference) =>
        ref.instanceId === scope.instanceId &&
        ref.siteId === scope.siteId &&
        ref.sourceId === pin.sourceId &&
        ref.installationId === installation.id;
    const options: SourceRuntimeOptions = {
        scope: {
            ...scope,
            authorityId: installation.authorityId,
            accountId: installation.accountId,
            runtimeInstanceId: installation.runtimeInstanceId,
        },
        nowSeconds: () => clock,
        installations: {
            get: async (ref) => {
                reads.full++;
                return matches(ref) ? { installation, revision: 1, authorityDigest } : null;
            },
            authorityState: async (refs) => {
                reads.metadata++;
                return refs.map((reference) => ({
                    reference,
                    revision: matches(reference) ? 1 : null,
                    authorityDigest: matches(reference) ? authorityDigest : null,
                }));
            },
        },
        authenticate: async (request) =>
            verifySourceInvocationToken(request.headers.get("authorization")!.slice(7), secret, clock),
        authorize: async () => true,
    };
    return {
        options,
        reads,
        pin,
        secret,
        claims(capabilityId: string, patch: Partial<SourceInvocationClaims> = {}): SourceInvocationClaims {
            return {
                protocol: "ulvia-source-invocation/v1",
                requestId: crypto.randomUUID(),
                ...scope,
                runtimeInstanceId: installation.runtimeInstanceId,
                accountId: installation.accountId,
                installationId: installation.id,
                authorityDigest,
                source: pin,
                requested: pin,
                capabilityId,
                binding: { id: "http", transport: "http" },
                actor: { kind: "anonymous" },
                issuedAt: clock,
                expiresAt: clock + 30,
                ...patch,
            };
        },
    };
}
