export const COLLECTION_INSTALLATION_REASONS = [
    "DEPENDENCY_MISSING",
    "DEPENDENCY_VERSION_MISMATCH",
    "DEPENDENCY_NOT_EXPORTED",
    "DEPENDENCY_RESOURCE_MISSING",
    "DEPENDENCY_CYCLE",
    "RESOURCE_COLLISION",
    "RESOURCE_INVALID",
    "REVISION_CHANGED",
    "ALREADY_INSTALLED",
    "DUPLICATE_COLLECTION",
] as const;

export type CollectionInstallationIssue = Readonly<{
    reason: (typeof COLLECTION_INSTALLATION_REASONS)[number];
    collectionId?: string;
    dependencyCollectionId?: string;
    resourceKind?: string;
    resourceId?: string;
    versionRange?: string;
    installedVersion?: string;
    dependencyPath?: readonly string[];
    truncated?: boolean;
    expectedRevision?: number;
    actualRevision?: number;
}>;

/** Deliberate installation refusal; never classify a business failure from HTTP status alone. */
export class CollectionInstallationError extends Error {
    readonly status = 409;
    readonly details: CollectionInstallationIssue;
    readonly issue: { code: string; parameters: Readonly<Record<string, string | number>> };
    constructor(details: CollectionInstallationIssue, diagnostic?: string) {
        super(diagnostic ?? `Collection installation refused: ${details.reason}`);
        this.name = "CollectionInstallationError";
        this.details = structuredClone(details);
        this.issue = {
            code: `collection.installation.${details.reason.toLowerCase()}`,
            parameters: Object.fromEntries(
                Object.entries(details).filter(
                    (entry): entry is [string, string | number] =>
                        typeof entry[1] === "string" || typeof entry[1] === "number",
                ),
            ),
        };
    }
}
