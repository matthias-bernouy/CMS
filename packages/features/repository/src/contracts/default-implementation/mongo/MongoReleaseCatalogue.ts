import { MongoDocumentationAssets } from "./documentation";
import { verifyStoredContractReleaseJson } from "@bernouy/ulvia-sources/language";
import { VerifiedArtifactCache } from "@bernouy/ulvia-sources/language/catalogue";
import type { Db } from "mongodb";
import { MongoServerError } from "mongodb";
import type { AdmittedContractRelease } from "@bernouy/ulvia-sources/language";
import type { ReleaseDigest } from "@bernouy/ulvia-sources/language";
import { verifyAdmission } from "@bernouy/ulvia-sources/language/validation";
import { verifyEvolution } from "@bernouy/ulvia-sources/language/validation";
import { compareSemVer } from "@bernouy/ulvia-sources/language/compatibility";
import { verifySpecialization } from "@bernouy/ulvia-sources/language/catalogue";
import { ReleaseValidationError } from "@bernouy/ulvia-sources/language";
import { DEFAULT_RELEASE_LIMITS, type ReleaseLimits } from "@bernouy/ulvia-sources/language";
import { catalogueRevision } from "@bernouy/ulvia-sources/language/protocol";
import {
    normalizeReleaseDeprecation,
    normalizeReleaseYank,
} from "repository/contracts/default-implementation/memory/normalizeReleaseMetadata";
import type {
    CatalogueContractRelease,
    ContractReleaseDeprecation,
    ContractReleaseYank,
} from "@bernouy/ulvia-sources/language/catalogue";
import type { ReleaseCatalogue } from "repository/contracts/interfaces/ReleaseCatalogue";
import {
    type ReleaseArtifact,
    type ReleaseHead,
    type ReleaseVersionEntry,
    recordsForHead,
    releaseRecord,
    releaseRecordFromAdmission,
} from "./records";

/** Immutable digest artifacts become visible only through a revisioned per-contract head. */
export class MongoReleaseCatalogue implements ReleaseCatalogue {
    readonly #verified = new VerifiedArtifactCache<AdmittedContractRelease>();
    readonly #documents: MongoDocumentationAssets;
    readonly #heads;
    readonly #artifacts;
    readonly #limits: Readonly<ReleaseLimits>;

    constructor(
        db: Db,
        limits: Readonly<ReleaseLimits> = DEFAULT_RELEASE_LIMITS,
        private readonly clock: () => Date = () => new Date(),
    ) {
        this.#documents = new MongoDocumentationAssets(db);
        this.#heads = db.collection<ReleaseHead>("cms_contract_heads");
        this.#artifacts = db.collection<ReleaseArtifact>("cms_contract_artifacts");
        this.#limits = Object.freeze({ ...limits });
    }

    async readDocumentation(digest: ReleaseDigest, path: string): Promise<Blob | null> {
        const record = await this.findByDigest(digest);
        const document = record?.admission.release.documentation?.find((doc) => doc.path === path);
        return document ? this.#documents.get(document) : null;
    }

    async revision(): Promise<string> {
        const heads = await this.#heads.find({}, { projection: { _id: 1, revision: 1 } }).toArray();
        heads.sort((left, right) => (left._id < right._id ? -1 : left._id > right._id ? 1 : 0));
        return catalogueRevision(heads.map((head) => [head._id, head.revision]));
    }

    async get(contractId: string, version: string): Promise<CatalogueContractRelease | null> {
        const head = await this.#heads.findOne({ _id: contractId });
        const entry = head?.versions.find((item) => item.version === version);
        if (!head || !entry) {
            return null;
        }
        const record = await this.readRecord(entry);
        this.assertIdentity(head, record);
        return record;
    }

    async findByDigest(digest: ReleaseDigest): Promise<CatalogueContractRelease | null> {
        const cached = this.#verified.peek(digest);
        if (cached) {
            const current = await this.get(cached.release.contractId, cached.release.version);
            return current?.admission.digest === digest ? current : null;
        }
        const artifact = await this.#artifacts.findOne({ _id: digest });
        if (!artifact) {
            return null;
        }
        return this.get(artifact.admission.release.contractId, artifact.admission.release.version).then((record) =>
            record?.admission.digest === digest ? record : null,
        );
    }

    async list(contractId?: string): Promise<readonly CatalogueContractRelease[]> {
        const heads =
            contractId === undefined
                ? await this.#heads.find({}).toArray()
                : await this.#heads.find({ _id: contractId }).toArray();
        const records = (
            await Promise.all(
                heads.map((head) =>
                    recordsForHead(head, this.#artifacts, this.#limits, (entry) => this.readRecord(entry)),
                ),
            )
        ).flat();
        records.sort((left, right) => compareSemVer(left.admission.release.version, right.admission.release.version));
        return Object.freeze(records);
    }

    async publish(value: AdmittedContractRelease): Promise<CatalogueContractRelease> {
        const admission = await verifyAdmission(value, this.#limits);
        if (admission.fixtureAssets?.length) {
            throw new ReleaseValidationError("invalid_contract", "Mongo fixture-asset storage is not available yet");
        }
        const { contractId, version, publisherId } = admission.release;
        const { documentationAssets: _documents, ...metadata } = admission;
        const artifact: ReleaseArtifact = { _id: admission.digest, admission: metadata };
        for (;;) {
            const head = await this.#heads.findOne({ _id: contractId });
            const existing = head?.versions.find((entry) => entry.version === version);
            if (existing) {
                if (existing.digest !== admission.digest) {
                    throw new ReleaseValidationError(
                        "invalid_contract",
                        `${contractId}@${version} is already published`,
                    );
                }
                return (await this.get(contractId, version))!;
            }
            if (head?.publisherId && head.publisherId !== publisherId) {
                throw new ReleaseValidationError(
                    "invalid_contract",
                    "publisher ownership cannot change",
                    "$.publisherId",
                );
            }
            if (head && head.versions.length >= 2048) {
                throw new ReleaseValidationError("invalid_contract", "contract has too many published releases");
            }
            const catalogue = await this.list();
            verifySpecialization(admission.release, catalogue);
            verifyEvolution(admission.release, catalogue, this.#limits);
            await this.#documents.store(admission);
            try {
                await this.#artifacts.insertOne(structuredClone(artifact));
            } catch (error) {
                if (!duplicateKey(error)) {
                    throw error;
                }
            }
            const persisted = await this.#artifacts.findOne({ _id: admission.digest });
            if (
                !persisted ||
                (
                    await verifyStoredContractReleaseJson(
                        persisted.admission.canonicalJson,
                        admission.digest,
                        this.#limits,
                    )
                ).digest !== admission.digest
            ) {
                throw new ReleaseValidationError(
                    "invalid_contract",
                    "persisted release artifact failed integrity verification",
                );
            }
            const entry: ReleaseVersionEntry = {
                version,
                digest: admission.digest,
                publishedAt: this.clock().toISOString(),
            };
            const next: ReleaseHead = {
                _id: contractId,
                revision: (head?.revision ?? 0) + 1,
                publisherId,
                versions: [...(head?.versions ?? []), entry],
            };
            if (await this.writeHead(head, next)) {
                return releaseRecord(artifact, entry, this.#limits);
            }
        }
    }

    async setDeprecation(contractId: string, version: string, value: ContractReleaseDeprecation | null) {
        const snapshot = value === null ? null : structuredClone(value);
        return this.updateEntry(contractId, version, (entry, head) => ({
            ...entry,
            deprecation:
                snapshot === null
                    ? undefined
                    : normalizeReleaseDeprecation(snapshot, contractId, version, (_id, candidate) =>
                          head.versions.some((item) => item.version === candidate),
                      ),
        }));
    }

    async setYank(contractId: string, version: string, value: ContractReleaseYank | null) {
        const snapshot = value === null ? null : structuredClone(value);
        return this.updateEntry(contractId, version, (entry) => ({
            ...entry,
            yank: snapshot === null ? undefined : normalizeReleaseYank(snapshot),
        }));
    }

    private async updateEntry(
        contractId: string,
        version: string,
        update: (entry: ReleaseVersionEntry, head: ReleaseHead) => ReleaseVersionEntry,
    ): Promise<CatalogueContractRelease> {
        for (;;) {
            const head = await this.#heads.findOne({ _id: contractId });
            const entry = head?.versions.find((item) => item.version === version);
            if (!head || !entry) {
                throw new ReleaseValidationError("invalid_contract", `${contractId}@${version} is not published`);
            }
            const changed = update(entry, head);
            const next = {
                ...head,
                revision: head.revision + 1,
                versions: head.versions.map((item) => (item.version === version ? changed : item)),
            };
            if (await this.writeHead(head, next)) {
                return releaseRecord(await this.#artifacts.findOne({ _id: entry.digest }), changed, this.#limits);
            }
        }
    }

    private async readRecord(entry: ReleaseVersionEntry) {
        const admission = await this.#verified.get(
            entry.digest,
            async () =>
                (await releaseRecord(await this.#artifacts.findOne({ _id: entry.digest }), entry, this.#limits))
                    .admission,
        );
        return releaseRecordFromAdmission(admission, entry);
    }

    private async writeHead(before: ReleaseHead | null, after: ReleaseHead): Promise<boolean> {
        if (before) {
            const result = await this.#heads.replaceOne({ _id: before._id, revision: before.revision }, after);
            return result.matchedCount === 1;
        }
        try {
            await this.#heads.insertOne(after);
            return true;
        } catch (error) {
            if (duplicateKey(error)) {
                return false;
            }
            throw error;
        }
    }

    private assertIdentity(head: ReleaseHead, record: CatalogueContractRelease): void {
        if (
            record.admission.release.contractId !== head._id ||
            record.admission.release.publisherId !== head.publisherId
        ) {
            throw new ReleaseValidationError("invalid_contract", "published release index disagrees with artifact");
        }
    }
}

function duplicateKey(error: unknown): boolean {
    return error instanceof MongoServerError && error.code === 11000;
}
