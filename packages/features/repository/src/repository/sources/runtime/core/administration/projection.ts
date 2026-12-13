import type { StoredSourceInstallation, StoredSourceSelections } from "@bernouy/ulvia-sources/runtime";
import type { SourceInstallationSummary, SourceSelectionSummary } from "../../interfaces/administration";
import { deepFreeze } from "@bernouy/ulvia-sources/language/protocol";

/** No configuration, secret references or untrusted complete reports enter administration responses. */
export function sourceInstallationSummary(row: StoredSourceInstallation): SourceInstallationSummary {
    const installed = row.installation;
    return deepFreeze({
        ...installed.approval.source,
        installationId: installed.id,
        authorityId: installed.authorityId,
        accountId: installed.accountId,
        runtimeInstanceId: installed.runtimeInstanceId,
        endpoint: installed.endpoint,
        status: installed.status,
        revision: row.revision,
        ...(row.observation
            ? { observedAt: row.observation.observedAt, reportedStatus: row.observation.report.status }
            : {}),
    });
}
export function sourceSelectionSummary(row: StoredSourceSelections): SourceSelectionSummary {
    return deepFreeze({
        revision: row.revision,
        selections: row.selections.map(({ sourceId, version, digest, installationId }) => ({
            sourceId,
            version,
            digest,
            installationId,
        })),
        grants: row.grants,
    });
}
