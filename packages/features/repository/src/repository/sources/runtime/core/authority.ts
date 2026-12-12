import type { SourceScope, SourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope, parseSourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import type { SourceInstallationAuthority } from "../interfaces/installations";
import { captured, object, referenceKey } from "./state";

export function sourceAuthorityReferences(scope: SourceScope, values: readonly SourceInstallationReference[]) {
    if (!Array.isArray(values) || values.length > 128) {
        throw new TypeError("Source authority read exceeds its count bound");
    }
    const references = values.map((value) => {
        const reference = parseSourceInstallationReference(value);
        assertSourceScope(reference, scope);
        return reference;
    });
    if (new Set(references.map(referenceKey)).size !== references.length) {
        throw new TypeError("Duplicate Source authority reference");
    }
    return Object.freeze(references);
}

export function sourceAuthorityState(
    references: readonly SourceInstallationReference[],
    value: unknown,
): readonly SourceInstallationAuthority[] {
    const rows = captured(value, 512 * 1024);
    if (!Array.isArray(rows) || rows.length !== references.length) {
        throw new TypeError("Source authority metadata count mismatch");
    }
    return Object.freeze(
        rows.map((value, index) => {
            const row = object(value, ["reference", "authorityDigest", "revision"]);
            const reference = parseSourceInstallationReference(row.reference);
            if (
                referenceKey(reference) !== referenceKey(references[index]!) ||
                (row.authorityDigest !== null &&
                    (typeof row.authorityDigest !== "string" || !/^sha256:[a-f0-9]{64}$/u.test(row.authorityDigest))) ||
                (row.authorityDigest === null
                    ? row.revision !== null
                    : !Number.isSafeInteger(row.revision) || (row.revision as number) < 1)
            ) {
                throw new TypeError("Source authority metadata coordinate or digest mismatch");
            }
            return Object.freeze({
                reference,
                authorityDigest: row.authorityDigest as string | null,
                revision: row.revision as number | null,
            });
        }),
    );
}
