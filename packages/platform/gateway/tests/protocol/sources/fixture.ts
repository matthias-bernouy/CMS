import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";
import type { SourceReceiverScope } from "@bernouy/cms-gateway/source/protocol";
import type { SourceInstallation, StoredSourceInstallation } from "@bernouy/ulvia-sources/runtime";
import { createHash } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { nativeStateFixture } from "../../../../sources/tests/native/fixture";

export const SECRET = "source-invocation-test-key-with-adequate-length";
export const NOW = Date.parse("2026-12-12T00:00:00Z") / 1000;
export function stored(installation: SourceInstallation): StoredSourceInstallation {
    return {
        installation,
        revision: 1,
        authorityDigest: `sha256:${createHash("sha256").update(canonicalizeIJson(installation)).digest("hex")}`,
    };
}
export async function invocationFixture() {
    const f = await nativeStateFixture();
    const current = stored(f.installation);
    const claims: SourceInvocationClaims = {
        protocol: "ulvia-source-invocation/v1",
        requestId: "00000000-0000-4000-8000-000000000001",
        instanceId: f.installation.instanceId,
        siteId: f.installation.siteId,
        runtimeInstanceId: f.installation.runtimeInstanceId,
        accountId: f.installation.accountId,
        installationId: f.installation.id,
        authorityDigest: current.authorityDigest,
        source: f.report.source,
        requested: f.report.source,
        capabilityId: "notes.available",
        binding: { id: "http", transport: "http" },
        actor: { kind: "anonymous" },
        issuedAt: NOW,
        expiresAt: NOW + 30,
    };
    const scope: SourceReceiverScope = {
        instanceId: claims.instanceId,
        siteId: claims.siteId,
        authorityId: f.installation.authorityId,
        runtimeInstanceId: claims.runtimeInstanceId,
        accountId: claims.accountId,
    };
    return { ...f, current, claims, scope };
}
