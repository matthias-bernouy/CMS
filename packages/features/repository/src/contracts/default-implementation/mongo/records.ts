import { verifyStoredContractReleaseJson } from "@bernouy/ulvia-sources/language";
import type { Collection } from "mongodb";
import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import type { ReleaseDigest } from "@bernouy/ulvia-sources/language";
import { verifyAdmission } from "@bernouy/ulvia-sources/language/validation";
import type { ReleaseLimits } from "@bernouy/ulvia-sources/language";
import { ReleaseValidationError } from "@bernouy/ulvia-sources/language";
import { deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type {
    CatalogueContractRelease,
    ContractReleaseDeprecation,
    ContractReleaseYank,
} from "@bernouy/ulvia-sources/language/catalogue";

export interface ReleaseVersionEntry {
    readonly version: string;
    readonly digest: ReleaseDigest;
    readonly publishedAt: string;
    readonly deprecation?: ContractReleaseDeprecation;
    readonly yank?: ContractReleaseYank;
}

export interface ReleaseHead {
    readonly _id: string;
    readonly revision: number;
    readonly publisherId: string;
    readonly versions: readonly ReleaseVersionEntry[];
}

export interface ReleaseArtifact {
    readonly _id: ReleaseDigest;
    readonly admission: AdmittedContractRelease;
}

export async function releaseRecord(
    artifact: ReleaseArtifact | null,
    entry: ReleaseVersionEntry,
    limits: Readonly<ReleaseLimits>,
): Promise<CatalogueContractRelease> {
    if (!artifact || artifact._id !== entry.digest) {
        throw new ReleaseValidationError("invalid_contract", "published release artifact is missing");
    }
    const admission = artifact.admission.release.documentation?.length
        ? await verifyStoredContractReleaseJson(artifact.admission.canonicalJson, artifact._id, limits)
        : await verifyAdmission(artifact.admission, limits);
    if (admission.digest !== entry.digest || admission.release.version !== entry.version) {
        throw new ReleaseValidationError("invalid_contract", "published release artifact disagrees with catalogue");
    }
    return releaseRecordFromAdmission(admission, entry);
}

export async function recordsForHead(
    head: ReleaseHead,
    artifacts: Collection<ReleaseArtifact>,
    limits: Readonly<ReleaseLimits>,
    read?: (entry: ReleaseVersionEntry) => Promise<CatalogueContractRelease>,
): Promise<readonly CatalogueContractRelease[]> {
    if (!Number.isSafeInteger(head.revision) || head.revision < 1 || head.versions.length > 2048) {
        throw new ReleaseValidationError("invalid_contract", "published release index is invalid");
    }
    return Promise.all(
        head.versions.map(async (entry) => {
            const record = await (read
                ? read(entry)
                : releaseRecord(await artifacts.findOne({ _id: entry.digest }), entry, limits));
            if (
                record.admission.release.contractId !== head._id ||
                record.admission.release.publisherId !== head.publisherId
            ) {
                throw new ReleaseValidationError("invalid_contract", "published release index disagrees with artifact");
            }
            return record;
        }),
    );
}

export function releaseRecordFromAdmission(
    admission: AdmittedContractRelease,
    entry: ReleaseVersionEntry,
): CatalogueContractRelease {
    if (admission.digest !== entry.digest || admission.release.version !== entry.version) {
        throw new ReleaseValidationError("invalid_contract", "Published index disagrees with verified artifact");
    }
    return Object.freeze({
        admission,
        ...deepFreeze({
            publishedAt: entry.publishedAt,
            ...(entry.deprecation ? { deprecation: entry.deprecation } : {}),
            ...(entry.yank ? { yank: entry.yank } : {}),
        }),
    });
}
