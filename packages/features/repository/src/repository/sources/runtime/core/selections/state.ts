import type {
    SourceScope,
    StoredSourceSelections,
    SourceSelection,
    SourceSelectionInstallationPin,
} from "@bernouy/ulvia-sources/runtime";
import {
    assertSourceScope,
    parseSourceSelections,
    parseSourceCapabilityGrants,
    parseSourceInstallationReference,
} from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, deepFreeze, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceSelectionDocument } from "../../interfaces/selections";
import { captured, object, timestamp, referenceKey } from "../state";

const SOURCE_SELECTION_BYTES = 3 * 1024 * 1024;
const digest = (value: unknown) => {
    if (typeof value !== "string" || !/^sha256:[a-f0-9]{64}$/u.test(value)) {
        throw new TypeError("Source selection review requires SHA-256 identities");
    }
    return value;
};
export function selectionScopeKey(scope: SourceScope) {
    assertSourceScope(scope, scope);
    return `${scope.instanceId}\0${scope.siteId}`;
}
export function selectionReference(selection: SourceSelection) {
    return parseSourceInstallationReference({
        instanceId: selection.instanceId,
        siteId: selection.siteId,
        sourceId: selection.sourceId,
        installationId: selection.installationId,
    });
}
export function parseStoredSourceSelections(scope: SourceScope, value: unknown): StoredSourceSelections {
    const row = object(captured(value, SOURCE_SELECTION_BYTES), [
        "format",
        "instanceId",
        "siteId",
        "revision",
        "selections",
        "grants",
        "review",
        "updatedAt",
    ]);
    assertSourceScope(row as unknown as SourceScope, scope);
    if (
        row.format !== "ulvia-source-selections/v1" ||
        !Number.isSafeInteger(row.revision) ||
        (row.revision as number) < 1
    ) {
        throw new TypeError("Invalid native Source selection format or revision");
    }
    const selections = parseSourceSelections(scope, row.selections);
    const review = object(row.review, ["planDigest", "installations"]);
    const installations = parseSourceSelectionInstallationPins(selections, review.installations);
    return deepFreeze({
        format: "ulvia-source-selections/v1",
        instanceId: scope.instanceId,
        siteId: scope.siteId,
        revision: row.revision as number,
        selections,
        grants: parseSourceCapabilityGrants(row.grants),
        review: { planDigest: digest(review.planDigest), installations },
        updatedAt: timestamp(row.updatedAt),
    });
}
export function parseSourceSelectionInstallationPins(
    selections: readonly SourceSelection[],
    value: unknown,
): readonly SourceSelectionInstallationPin[] {
    const input = captured(value, 256 * 1024);
    if (!Array.isArray(input) || input.length !== selections.length) {
        throw new TypeError("Source review installation count mismatch");
    }
    return deepFreeze(
        input.map((value, index) => {
            const pin = object(value, ["reference", "authorityDigest"]);
            const reference = parseSourceInstallationReference(pin.reference);
            if (referenceKey(reference) !== referenceKey(selectionReference(selections[index]!))) {
                throw new TypeError("Source review installation coordinate mismatch");
            }
            return { reference, authorityDigest: digest(pin.authorityDigest) };
        }),
    );
}

export function sourceSelectionDocument(value: StoredSourceSelections): SourceSelectionDocument {
    const state = parseStoredSourceSelections(value, value);
    const canonicalJson = canonicalizeIJson(state);
    return {
        _id: selectionScopeKey(state),
        instanceId: state.instanceId,
        siteId: state.siteId,
        revision: state.revision,
        bytes: Buffer.byteLength(canonicalJson),
        canonicalJson,
    };
}
export function readSourceSelectionDocument(scope: SourceScope, row: SourceSelectionDocument): StoredSourceSelections {
    validateSourceSelectionHeader(scope, row);
    if (typeof row.canonicalJson !== "string" || Buffer.byteLength(row.canonicalJson) !== row.bytes) {
        throw new TypeError("Corrupt native Source selection document body");
    }
    const result = parseStoredSourceSelections(scope, parseStrictJson(row.canonicalJson, SOURCE_SELECTION_BYTES, 34));
    if (result.revision !== row.revision || canonicalizeIJson(result) !== row.canonicalJson) {
        throw new TypeError("Corrupt native Source selection body or revision");
    }
    return result;
}
export function validateSourceSelectionHeader(
    scope: SourceScope,
    row: Omit<SourceSelectionDocument, "canonicalJson">,
): void {
    assertSourceScope(row, scope);
    if (
        row._id !== selectionScopeKey(scope) ||
        !Number.isSafeInteger(row.bytes) ||
        row.bytes < 1 ||
        row.bytes > SOURCE_SELECTION_BYTES ||
        !Number.isSafeInteger(row.revision) ||
        row.revision < 1
    ) {
        throw new TypeError("Corrupt native Source selection document");
    }
}
