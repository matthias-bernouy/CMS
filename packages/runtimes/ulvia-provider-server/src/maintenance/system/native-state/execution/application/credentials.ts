import { randomBytes } from "node:crypto";
import type { SourceInstallation } from "@bernouy/ulvia-sources/runtime";
import type { SourceCredentialIdentity, SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";

type MigrationCredentials = Pick<SourceCredentialStore, "state" | "read" | "create">;

export function installationCredentials(installation: SourceInstallation): readonly SourceCredentialIdentity[] {
    const reference = {
        instanceId: installation.instanceId,
        siteId: installation.siteId,
        sourceId: installation.approval.source.sourceId,
        installationId: installation.id,
    };
    if (!installation.gatewayCredentialRef) {
        throw new Error("SYSTEM_SOURCE_STATE_RETURN_CREDENTIAL_REQUIRED");
    }
    return [
        { ...reference, direction: "forward", credentialRef: installation.credentialRef },
        { ...reference, direction: "return", credentialRef: installation.gatewayCredentialRef },
    ];
}
export async function inspectMigrationCredential(
    store: MigrationCredentials,
    identity: SourceCredentialIdentity,
    approvedAt: string | null,
) {
    const state = await store.state(identity);
    if (
        state &&
        (!approvedAt ||
            state.status !== "active" ||
            state.revision !== 1 ||
            Date.parse(state.createdAt) < Date.parse(approvedAt))
    ) {
        throw new Error("SYSTEM_SOURCE_STATE_CREDENTIAL_CONFLICT");
    }
    if (state && !(await store.read(identity))) {
        throw new Error("SYSTEM_SOURCE_STATE_CREDENTIAL_UNAVAILABLE");
    }
    return state;
}
export async function ensureMigrationCredentials(
    store: MigrationCredentials,
    installation: SourceInstallation,
    assertMaintenance: () => Promise<void>,
) {
    for (const identity of installationCredentials(installation)) {
        await assertMaintenance();
        if (!(await inspectMigrationCredential(store, identity, installation.approval.approvedAt))) {
            // Never reuse the predecessor authority-wide secret; each direction receives independent entropy.
            await store.create({ identity, secret: randomBytes(48).toString("base64url") });
        }
    }
}
