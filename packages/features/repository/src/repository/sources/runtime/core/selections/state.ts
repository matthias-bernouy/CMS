import type { SourceScope, StoredSourceSelections } from "@bernouy/ulvia-sources/runtime";
import { createHash } from "node:crypto";
import {
    assertSourceScope,
    parseStoredSourceSelections,
    SOURCE_SELECTION_STATE_BYTES,
} from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceSelectionDocument } from "../../interfaces/selections";

export function selectionScopeKey(scope: SourceScope) {
    assertSourceScope(scope, scope);
    return `${scope.instanceId}\0${scope.siteId}`;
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
        stateDigest: `sha256:${createHash("sha256").update(canonicalJson).digest("hex")}`,
        canonicalJson,
    };
}
export function readSourceSelectionDocument(scope: SourceScope, row: SourceSelectionDocument): StoredSourceSelections {
    validateSourceSelectionHeader(scope, row);
    if (
        typeof row.canonicalJson !== "string" ||
        Buffer.byteLength(row.canonicalJson) !== row.bytes ||
        row.stateDigest !== `sha256:${createHash("sha256").update(row.canonicalJson).digest("hex")}`
    ) {
        throw new TypeError("Corrupt native Source selection document body");
    }
    const result = parseStoredSourceSelections(
        scope,
        parseStrictJson(row.canonicalJson, SOURCE_SELECTION_STATE_BYTES, 34),
    );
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
        row.bytes > SOURCE_SELECTION_STATE_BYTES ||
        typeof row.stateDigest !== "string" ||
        !/^sha256:[a-f0-9]{64}$/u.test(row.stateDigest) ||
        !Number.isSafeInteger(row.revision) ||
        row.revision < 1
    ) {
        throw new TypeError("Corrupt native Source selection document");
    }
}
