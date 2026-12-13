import { expect } from "bun:test";
import type { createNativeSourceGateway } from "../../../../packages/runtimes/ulvia-provider-server/src/runtime/gateway/native/sources";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import { SOURCE_RUNTIME_REPORT_PATH } from "@bernouy/ulvia-sources/runtime";
import type { SourceScope, StoredSourceInstallation } from "@bernouy/ulvia-sources/runtime";
import { signSourceInvocationToken } from "@bernouy/cms-gateway/source/protocol";

export async function rotateMountedSource(options: {
    gateway: Awaited<ReturnType<typeof createNativeSourceGateway>>;
    credentials: SourceCredentialStore;
    scope: SourceScope;
    installed: StoredSourceInstallation;
    origin: string;
}) {
    const { gateway, credentials, scope, origin } = options;
    const {
        format: _format,
        status: _status,
        approval,
        createdAt: _createdAt,
        updatedAt: _updatedAt,
        ...body
    } = options.installed.installation;
    const reference = { ...scope, sourceId: approval.source.sourceId, installationId: body.id };
    const old = (await credentials.read({ ...reference, direction: "forward", credentialRef: body.credentialRef }))!;
    const getReport = async (secret: string) => {
        const response = await fetch(`${origin}${SOURCE_RUNTIME_REPORT_PATH}`, {
            headers: { authorization: `Bearer ${secret}` },
        });
        expect(response.status).toBe(200);
        return response.json();
    };
    const report: unknown = await getReport(old.secret);
    const credentialRef = "${SOURCE_FORWARD_ROTATED}";
    await credentials.create({
        identity: { ...reference, direction: "forward", credentialRef },
        secret: `${crypto.randomUUID()}${crypto.randomUUID()}`,
    });
    const current = (await gateway.installations.get(reference))!;
    const changed = await gateway.installations.reapprove(reference, current.revision, {
        candidate: { ...body, credentialRef, source: approval.source },
        report,
        preparedAt: new Date().toISOString(),
        approvedBy: "test:operator",
    });
    expect(changed.observation?.report).toEqual(report);
    const fresh = (await credentials.read({ ...reference, direction: "forward", credentialRef }))!;
    const observed = await getReport(fresh.secret);
    const latest = (await gateway.installations.get(reference))!;
    await gateway.installations.recordObservation(reference, latest.revision, observed);
    const selected = (await gateway.selections.get(scope))!;
    await gateway.selections.replace(scope, selected.selections, selected.revision, selected.grants);
    const now = Math.floor(Date.now() / 1000);
    const forged = signSourceInvocationToken(old.secret, {
        protocol: "ulvia-source-invocation/v1",
        requestId: crypto.randomUUID(),
        ...scope,
        runtimeInstanceId: changed.installation.runtimeInstanceId,
        accountId: changed.installation.accountId,
        installationId: body.id,
        authorityDigest: changed.authorityDigest,
        source: approval.source,
        requested: approval.source,
        capabilityId: "pages.list",
        binding: { id: "http", transport: "http" },
        actor: { kind: "anonymous" },
        issuedAt: now,
        expiresAt: now + 30,
    });
    const refused = await fetch(`${origin}/pages`, { headers: { authorization: `Bearer ${forged}` } });
    expect(refused.status).toBe(401);
    await refused.body?.cancel();
}
