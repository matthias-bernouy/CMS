import type { SourceScope, SourceSelection, SourceInstallation } from "../../interfaces/SourceState";
import { snapshot, record, identifier, sourceReference } from "../fields";
import { assertSourceScope, parseSourceInstallation } from "../installation";
import { canonicalizeIJson, deepFreeze } from "ulvia-sources/language/exports/protocol";

export function parseSourceSelections(scope: SourceScope, value: unknown): readonly SourceSelection[] {
    assertSourceScope(scope, scope);
    const input = snapshot(value, 1024 * 1024);
    if (!Array.isArray(input) || input.length > 128) {
        throw new TypeError("Source selection count exceeds its bound");
    }
    const seen = new Set<string>();
    return deepFreeze(
        input
            .map((value) => {
                const row = record(value, ["instanceId", "siteId", "sourceId", "version", "digest", "installationId"]);
                const selection = {
                    instanceId: identifier(row.instanceId),
                    siteId: identifier(row.siteId),
                    ...sourceReference({ sourceId: row.sourceId, version: row.version, digest: row.digest }),
                    installationId: identifier(row.installationId),
                };
                assertSourceScope(selection, scope);
                if (seen.has(selection.sourceId)) {
                    throw new TypeError("Duplicate selected Source identity");
                }
                seen.add(selection.sourceId);
                return selection;
            })
            .sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0)),
    );
}

export const installationKey = (sourceId: string, installationId: string) => `${sourceId}\0${installationId}`;

export function captureSourceInstallations(scope: SourceScope, value: readonly SourceInstallation[]) {
    if (!Array.isArray(value) || value.length > 256) {
        throw new TypeError("Source installation inventory exceeds its count bound");
    }
    const result = new Map<string, SourceInstallation>();
    let bytes = 0;
    for (const input of value) {
        const installation = parseSourceInstallation(input);
        assertSourceScope(installation, scope);
        bytes += new TextEncoder().encode(canonicalizeIJson(installation)).byteLength;
        if (bytes > 4 * 1024 * 1024) {
            throw new TypeError("Source installation inventory exceeds its 4 MiB bound");
        }
        const key = installationKey(installation.approval.source.sourceId, installation.id);
        if (result.has(key)) {
            throw new TypeError("Duplicate scoped Source installation");
        }
        result.set(key, installation);
    }
    return result;
}
