import type { SourceScope, SourceSelection } from "../../interfaces/SourceState";
import type {
    StoredSourceSelections,
    SourceSelectionInstallationPin,
    SourceSelectionStateHead,
} from "../../interfaces/SourceSelectionState";
import { assertSourceScope, parseSourceInstallationReference } from "../installation";
import { parseSourceSelections } from "./parse";
import { parseSourceCapabilityGrants } from "./grants";
import { snapshot, record, dateTime } from "../fields";
import { canonicalizeIJson, deepFreeze } from "ulvia-sources/language/exports/protocol";

export const SOURCE_SELECTION_STATE_BYTES = 3 * 1024 * 1024;
const digest = (value: unknown) => {
    if (typeof value !== "string" || !/^sha256:[a-f0-9]{64}$/u.test(value)) {
        throw new TypeError("Source selection review requires SHA-256 identities");
    }
    return value;
};
function storedTimestamp(value: unknown) {
    const result = dateTime(value);
    if (!Number.isFinite(Date.parse(result))) {
        throw new TypeError("Invalid native Source selection timestamp");
    }
    return result;
}

export function sourceSelectionReference(selection: SourceSelection) {
    return parseSourceInstallationReference({
        instanceId: selection.instanceId,
        siteId: selection.siteId,
        sourceId: selection.sourceId,
        installationId: selection.installationId,
    });
}
export function parseSourceSelectionStateHead(scope: SourceScope, value: unknown): SourceSelectionStateHead {
    const expected = Object.freeze({ instanceId: scope.instanceId, siteId: scope.siteId });
    assertSourceScope(expected, expected);
    const row = record(snapshot(value, 4096), ["instanceId", "siteId", "revision", "stateDigest"]);
    assertSourceScope(row as unknown as SourceScope, expected);
    if (!Number.isSafeInteger(row.revision) || (row.revision as number) < 1) {
        throw new TypeError("Invalid native Source selection authority revision");
    }
    return deepFreeze({
        instanceId: expected.instanceId,
        siteId: expected.siteId,
        revision: row.revision as number,
        stateDigest: digest(row.stateDigest),
    });
}
export function parseStoredSourceSelections(scope: SourceScope, value: unknown): StoredSourceSelections {
    const expected = Object.freeze({ instanceId: scope.instanceId, siteId: scope.siteId });
    assertSourceScope(expected, expected);
    const row = record(snapshot(value, SOURCE_SELECTION_STATE_BYTES), [
        "format",
        "instanceId",
        "siteId",
        "revision",
        "selections",
        "grants",
        "review",
        "updatedAt",
    ]);
    assertSourceScope(row as unknown as SourceScope, expected);
    if (
        row.format !== "ulvia-source-selections/v1" ||
        !Number.isSafeInteger(row.revision) ||
        (row.revision as number) < 1
    ) {
        throw new TypeError("Invalid native Source selection format or revision");
    }
    const selections = parseSourceSelections(expected, row.selections);
    const review = record(row.review, ["planDigest", "installations"]);
    const installations = parseSourceSelectionInstallationPins(selections, review.installations);
    return deepFreeze({
        format: "ulvia-source-selections/v1",
        instanceId: expected.instanceId,
        siteId: expected.siteId,
        revision: row.revision as number,
        selections,
        grants: parseSourceCapabilityGrants(row.grants),
        review: { planDigest: digest(review.planDigest), installations },
        updatedAt: storedTimestamp(row.updatedAt),
    });
}
export function parseSourceSelectionInstallationPins(
    selections: readonly SourceSelection[],
    value: unknown,
): readonly SourceSelectionInstallationPin[] {
    const input = snapshot(value, 256 * 1024);
    if (!Array.isArray(input) || input.length !== selections.length) {
        throw new TypeError("Source review installation count mismatch");
    }
    return deepFreeze(
        input.map((value, index) => {
            const pin = record(value, ["reference", "authorityDigest"]);
            const reference = parseSourceInstallationReference(pin.reference);
            if (canonicalizeIJson(reference) !== canonicalizeIJson(sourceSelectionReference(selections[index]!))) {
                throw new TypeError("Source review installation coordinate mismatch");
            }
            return { reference, authorityDigest: digest(pin.authorityDigest) };
        }),
    );
}
