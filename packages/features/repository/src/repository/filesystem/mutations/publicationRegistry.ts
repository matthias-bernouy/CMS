import { sourceApiReadThrough } from "repository/repository/sources/releases/projections/readThrough";
import { SourceApiCatalogue } from "repository/repository/sources/releases/projections/catalogue";
import type { ReleaseCatalogue } from "repository/contracts/interfaces/ReleaseCatalogue";
import { LocalSourceReleases } from "repository/repository/sources/releases/filesystem";
import { admitSourceReleaseJson } from "@bernouy/ulvia-sources";
import type { CollectionVerifier } from "repository/collections/sources/verification";
import { LocalWorkflowReleases } from "../artifacts/workflows";
import { collectionSourceAssets } from "../../publication/sourceAssets";
import { buildCollectionBundle, publishBuiltCollection, publishCollectionBundle } from "../builds/collections";
import { createHash } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { checkCollectionHistory } from "../artifacts/collectionHistory";
import { RepositoryRequestError } from "../../core/errors";
import { parseCollectionReleaseJson } from "repository/collections/core/parsing/parseCollectionRelease";
import { CollectionPublicationError } from "repository/collections/core/errors";
import type {
    PublicationEnvelope,
    RemoteCoordinate,
    RepositoryArtifactKind,
    RepositoryPublicationRegistry,
    RepositoryPublicationResult,
    RepositoryYankResult,
} from "repository/repository/publication/types";
import { LocalArtifactFiles } from "../artifacts/files";
import { LocalCollectionRepository } from "../artifacts/collections";
import { LocalContractReleases } from "../contracts";
import { withRepositoryWriteLock } from "../core/lock";
import { LocalProviderReleases } from "../providers";
import { LocalRepositoryYanks } from "../yanks";
import { prepareRecipeYank } from "../artifacts/discovery/prepare";
import type { FilesystemRepositoryCatalogueIndex } from "../catalogueIndex";

/** Reference filesystem adapter for the storage-independent publication endpoint. */
export class FilesystemRepositoryPublicationRegistry implements RepositoryPublicationRegistry {
    private readonly collections: LocalCollectionRepository;
    private readonly sourceApis: ReleaseCatalogue;
    constructor(
        private readonly root: string,
        private readonly index?: FilesystemRepositoryCatalogueIndex,
        private readonly verifier?: CollectionVerifier,
        installedSourceApis?: ReleaseCatalogue,
    ) {
        this.collections = new LocalCollectionRepository(root, verifier);
        this.sourceApis = sourceApiReadThrough(
            new SourceApiCatalogue(new LocalSourceReleases(root)),
            installedSourceApis,
        );
    }

    async publish(envelope: PublicationEnvelope): Promise<RepositoryPublicationResult> {
        const published = await withRepositoryWriteLock(this.root, async () => {
            const files = new LocalArtifactFiles(this.root);
            const yanks = new LocalRepositoryYanks(this.root);
            const contracts = new LocalContractReleases(files, yanks);
            if (envelope.kind === "collection") {
                return publishCollectionBundle(this.root, envelope, this.sourceApis);
            }
            if (envelope.kind === "source") {
                const catalogue = new LocalSourceReleases(this.root);
                try {
                    const source = await admitSourceReleaseJson(envelope.canonicalJson, catalogue, envelope.assets);
                    const { added, admission } = await catalogue.publish(source);
                    return result("source", admission.release, admission.digest, added);
                } catch (error) {
                    if (error instanceof TypeError) {
                        throw new RepositoryRequestError(
                            "REJECTED",
                            "Source publication failed admission or dependency validation",
                            undefined,
                            undefined,
                            undefined,
                            { cause: error },
                        );
                    }
                    throw error;
                }
            }
            if (envelope.kind === "contract") {
                const { added, admission } = await contracts.publish(envelope.canonicalJson, envelope.assets);
                return result(envelope.kind, admission.release, admission.digest, added);
            }
            if (envelope.kind === "workflow") {
                if (envelope.assets.length || envelope.sourceJson !== undefined) {
                    throw new RepositoryRequestError("REJECTED", "Workflow manifests cannot contain executable assets");
                }
                const { added, admission } = await new LocalWorkflowReleases(
                    files,
                    { catalogue: async () => this.sourceApis },
                    yanks,
                ).publish(envelope.canonicalJson);
                return result("workflow", admission.manifest, admission.digest, added);
            }
            if (envelope.assets.length) {
                throw new RepositoryRequestError("REJECTED", "Provider manifests cannot contain assets");
            }
            const { added, admission } = await new LocalProviderReleases(files, contracts, yanks).release(
                envelope.canonicalJson,
            );
            return result(envelope.kind, admission.manifest, admission.digest, added);
        });
        this.index?.invalidate();
        return published;
    }

    async buildCollection(
        envelope: PublicationEnvelope,
        finalize: (publish: () => Promise<RepositoryPublicationResult>) => Promise<RepositoryPublicationResult>,
        signal?: AbortSignal,
    ) {
        const contracts = async () => this.sourceApis;
        const built = await buildCollectionBundle(this.root, envelope, contracts, signal);
        const published = await finalize(() =>
            withRepositoryWriteLock(
                this.root,
                async () =>
                    publishBuiltCollection(
                        this.root,
                        built,
                        await contracts(),
                        signal,
                        this.collections,
                        this.verifier,
                    ),
                signal,
            ),
        );
        this.index?.invalidate();
        return published;
    }

    async retainCollectionSources(coordinate: RemoteCoordinate, sourceJson: string, releaseDigest: string) {
        const artifact = await this.collections.get(coordinate.publisherId, coordinate.id, coordinate.version);
        if (coordinate.kind !== "collection" || !artifact || artifact.digest !== releaseDigest) {
            throw new RepositoryRequestError("REJECTED", "Source repair requires one exact published collection");
        }
        await this.publish({
            kind: "collection",
            canonicalJson: artifact.canonicalJson,
            assets: collectionSourceAssets(sourceJson, artifact.assets),
            sourceJson,
        });
    }

    async checkCollection(canonicalJson: string, namespace: string) {
        const release = parseCollectionReleaseJson(canonicalJson);
        if (canonicalizeIJson(release) !== canonicalJson) {
            throw new RepositoryRequestError("REJECTED", "Preflight requires canonical collection JSON");
        }
        if (release.publisherId !== namespace) {
            throw new RepositoryRequestError("REJECTED", "Collection is outside the owned namespace");
        }
        return withRepositoryWriteLock(this.root, async () => {
            const repository = this.collections;
            const existing = await repository.getMetadata(namespace, release.collectionId, release.version);
            if (existing && existing.canonicalJson !== canonicalJson) {
                throw new CollectionPublicationError("immutable_conflict");
            }
            const digest = `sha256:${createHash("sha256").update(canonicalJson).digest("hex")}`;
            return { complete: existing ? true : await checkCollectionHistory(this.root, release, repository), digest };
        });
    }

    async getPublicationState(coordinate: RemoteCoordinate) {
        await assertPublished(this.root, coordinate);
        return new LocalRepositoryYanks(this.root).state(
            coordinate.kind,
            coordinate.publisherId,
            coordinate.id,
            coordinate.version,
        );
    }

    async setYank(
        coordinate: RemoteCoordinate,
        reason: string | null,
        expectedRevision?: number,
    ): Promise<RepositoryYankResult> {
        const result = await withRepositoryWriteLock(this.root, async () => {
            await assertPublished(this.root, coordinate);
            await prepareRecipeYank(this.root, coordinate, reason !== null);
            const yank = await new LocalRepositoryYanks(this.root).set(
                coordinate.kind,
                coordinate.publisherId,
                coordinate.id,
                coordinate.version,
                reason,
                expectedRevision,
            );
            return { ...coordinate, yank };
        });
        this.index?.invalidate();
        return result;
    }
}

async function assertPublished(root: string, coordinate: RemoteCoordinate): Promise<void> {
    if (coordinate.kind === "collection") {
        const release = await new LocalCollectionRepository(root).getMetadata(
            coordinate.publisherId,
            coordinate.id,
            coordinate.version,
        );
        if (!release) {
            throw new RepositoryRequestError("NOT_FOUND", "Collection release is not published");
        }
        return;
    }
    const files = new LocalArtifactFiles(root);
    const type =
        coordinate.kind === "source"
            ? "sources"
            : coordinate.kind === "contract"
              ? "contracts"
              : coordinate.kind === "workflow"
                ? "workflows"
                : "providers";
    if (!(await files.get(type, coordinate.publisherId, coordinate.id, coordinate.version))) {
        throw new RepositoryRequestError("NOT_FOUND", `${coordinate.kind} release is not published`);
    }
}

function result(
    kind: RepositoryArtifactKind,
    release: unknown,
    digest: string,
    added: boolean,
): RepositoryPublicationResult {
    return { kind, added, digest, release };
}
