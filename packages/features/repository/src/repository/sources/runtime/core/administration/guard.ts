import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceAdministrationOptions, SourceSelectionCoordinate } from "../../interfaces/administration";
import type { SourceCapabilityGrants, StoredSourceSelections } from "@bernouy/ulvia-sources/runtime";

export class SourceAdministrationError extends Error {
    constructor(readonly code: "INVALID_INPUT" | "NOT_FOUND" | "FORBIDDEN" | "REVISION_CONFLICT" | "INVALID_STATE") {
        super("The Source administration request was refused.");
    }
}
export function protectSourceSelections<Context>(
    protectedSources: SourceAdministrationOptions<Context>["protectedSources"],
    previous: StoredSourceSelections,
    next: readonly SourceSelectionCoordinate[],
    grants: SourceCapabilityGrants,
) {
    for (const protectedSource of protectedSources) {
        const before = previous.selections.find(({ sourceId }) => sourceId === protectedSource.sourceId);
        if (!before) {
            throw new SourceAdministrationError("INVALID_STATE");
        }
        const after = next.find(({ sourceId }) => sourceId === protectedSource.sourceId);
        const { instanceId: _instance, siteId: _site, ...pin } = before;
        if (
            !after ||
            canonicalizeIJson(pin) !== canonicalizeIJson(after) ||
            grants.denied.some(
                ({ sourceId, capabilityId }) =>
                    sourceId === protectedSource.sourceId &&
                    (protectedSource.capabilityIds.length === 0 ||
                        protectedSource.capabilityIds.includes(capabilityId)),
            )
        ) {
            throw new SourceAdministrationError("FORBIDDEN");
        }
    }
}
export async function sourceAdministrationResult<T>(run: () => Promise<T>): Promise<T> {
    try {
        return await run();
    } catch (error) {
        if (error instanceof TypeError || error instanceof RangeError) {
            throw new SourceAdministrationError("INVALID_INPUT");
        }
        if (error instanceof Error) {
            if (
                [
                    "SOURCE_REVISION_CONFLICT",
                    "SOURCE_SELECTION_REVISION_CONFLICT",
                    "SOURCE_SELECTION_DEPENDENCIES_CHANGED",
                ].includes(error.message)
            ) {
                throw new SourceAdministrationError("REVISION_CONFLICT");
            }
            if (error.message === "SOURCE_INSTALLATION_NOT_FOUND") {
                throw new SourceAdministrationError("NOT_FOUND");
            }
            if (error.message === "SOURCE_REVOCATION_IS_TERMINAL") {
                throw new SourceAdministrationError("INVALID_STATE");
            }
        }
        throw error;
    }
}
