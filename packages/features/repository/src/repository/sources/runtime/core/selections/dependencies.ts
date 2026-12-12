import type {
    SourceSelection,
    SourceSelectionCatalogue,
    SourceCapabilityGrants,
    SourceSelectionInstallationPin,
    SourceInstallation,
} from "@bernouy/ulvia-sources/runtime";
import {
    parseSourceSelections,
    parseSourceCapabilityGrants,
    parseSourceInstallation,
} from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceSelectionDependencies, SourceSelectionSnapshot } from "../../interfaces/selections";
import type { SourceInstallationStore } from "../../interfaces/installations";
import { sourceSelectionReference, parseSourceSelectionInstallationPins } from "@bernouy/ulvia-sources/runtime";
import { referenceKey } from "../state";

/** Review reads only selected installations, never every installation or catalogue version. */
export class CatalogueSourceSelectionDependencies implements SourceSelectionDependencies {
    constructor(
        private readonly sources: SourceSelectionCatalogue,
        private readonly store: SourceInstallationStore,
    ) {}

    async capture(
        value: readonly SourceSelection[],
        supplied: SourceCapabilityGrants,
    ): Promise<SourceSelectionSnapshot> {
        const selections = parseSourceSelections(this.store.scope, value);
        const grants = parseSourceCapabilityGrants(supplied);
        const references = selections.map(sourceSelectionReference);
        const before = await this.store.authorityState(references);
        const installations: SourceInstallation[] = [];
        const pins: SourceSelectionInstallationPin[] = [];
        let bytes = 0;
        // Four in-flight bounded records add at most 4 MiB beyond the retained inventory budget.
        for (let offset = 0; offset < selections.length; offset += 4) {
            const batch = await Promise.all(
                references.slice(offset, offset + 4).map((reference) => this.store.get(reference)),
            );
            for (const [index, row] of batch.entries()) {
                const expected = before[offset + index];
                const reference = references[offset + index]!;
                if (
                    !row ||
                    !expected ||
                    referenceKey(expected.reference) !== referenceKey(reference) ||
                    row.authorityDigest !== expected.authorityDigest
                ) {
                    throw new Error("SOURCE_SELECTION_DEPENDENCIES_CHANGED");
                }
                const installation = parseSourceInstallation(row.installation);
                bytes += Buffer.byteLength(canonicalizeIJson(installation));
                if (bytes > 4 * 1024 * 1024) {
                    throw new TypeError("Selected installation snapshot exceeds its 4 MiB bound");
                }
                installations.push(installation);
                pins.push({ reference, authorityDigest: row.authorityDigest });
            }
        }
        if (!(await this.isCurrent(selections, pins))) {
            throw new Error("SOURCE_SELECTION_DEPENDENCIES_CHANGED");
        }
        return {
            installations: deepFreeze(pins),
            context: { installations: deepFreeze(installations), sources: this.sources, grants },
        };
    }

    async isCurrent(
        value: readonly SourceSelection[],
        supplied: readonly SourceSelectionInstallationPin[],
    ): Promise<boolean> {
        const selections = parseSourceSelections(this.store.scope, value);
        const pins = parseSourceSelectionInstallationPins(selections, supplied);
        const states = await this.store.authorityState(selections.map(sourceSelectionReference));
        if (states.some((state, index) => state.authorityDigest !== pins[index]!.authorityDigest)) {
            return false;
        }
        for (let offset = 0; offset < selections.length; offset += 4) {
            const checks = await Promise.all(
                selections.slice(offset, offset + 4).map(async (selection) => {
                    const source = await this.sources.get(selection.sourceId, selection.version);
                    return (
                        source?.release.sourceId === selection.sourceId &&
                        source.release.version === selection.version &&
                        source.digest === selection.digest &&
                        (await this.sources.isSelectable(selection.sourceId, selection.version)) === true
                    );
                }),
            );
            if (checks.some((current) => !current)) {
                return false;
            }
        }
        return true;
    }
}
