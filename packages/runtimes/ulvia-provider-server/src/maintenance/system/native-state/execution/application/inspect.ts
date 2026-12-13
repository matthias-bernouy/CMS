import type { SourceInstallation, StoredSourceSelections } from "@bernouy/ulvia-sources/runtime";
import type { SourceInstallationStore } from "@bernouy/repository/sources/runtime";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { installationCredentials, inspectMigrationCredential } from "./credentials";

/** Read-only whole-realm refusal before writes and before completing the offline intent. */
export async function inspectApplicationState(
    installations: SourceInstallationStore,
    credentials: Pick<SourceCredentialStore, "state" | "read" | "create">,
    expected: { readonly installations: readonly SourceInstallation[]; readonly state: StoredSourceSelections },
    selected: StoredSourceSelections | null,
    previous: boolean,
    approvedAt: string,
) {
    let after: string | undefined;
    let count = 0;
    do {
        const page = await installations.page({ limit: 100, ...(after ? { after } : {}) });
        for (const row of page.items) {
            count++;
            const target = expected.installations.find(
                (entry) =>
                    entry.id === row.installation.id &&
                    entry.approval.source.sourceId === row.installation.approval.source.sourceId,
            );
            if (
                !previous ||
                count > 128 ||
                !target ||
                canonicalizeIJson(target) !== canonicalizeIJson(row.installation) ||
                (!selected && (row.revision !== 1 || row.observation))
            ) {
                throw new Error("SYSTEM_SOURCE_STATE_INSTALLATION_CONFLICT");
            }
        }
        after = page.nextCursor;
    } while (after);
    if (selected && count !== expected.installations.length) {
        throw new Error("SYSTEM_SOURCE_STATE_INSTALLATION_CONFLICT");
    }
    for (const installation of expected.installations) {
        for (const identity of installationCredentials(installation)) {
            const state = await inspectMigrationCredential(credentials, identity, previous ? approvedAt : null);
            if (selected && !state) {
                throw new Error("SYSTEM_SOURCE_STATE_CREDENTIAL_UNAVAILABLE");
            }
        }
    }
}
