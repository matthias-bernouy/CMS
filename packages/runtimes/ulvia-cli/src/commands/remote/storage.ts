import { SourceApiCatalogue } from "@bernouy/repository/sources/execution";
import { LocalSourceReleases } from "@bernouy/repository/sources";
import { admitSourceReleaseJson } from "@bernouy/ulvia-sources";
import { admitWorkflowManifest } from "@bernouy/workflows/manifest";
import { collectionSourceAssets } from "@bernouy/repository/repository/publication";
import { FilesystemRepositorySourceStore } from "@bernouy/repository/repository/sources";
import { contractAssetDefinitions } from "@bernouy/ulvia-sources/language/documentation";
import {
    admitContractBundleJson,
    admitContractReleaseJson,
    parseContractReleaseJson,
} from "@bernouy/ulvia-sources/language";
import { admitProviderManifestJson } from "@bernouy/ulvia-sources/execution";
import type { ReleaseCatalogue } from "@bernouy/repository/contracts/catalogue";
import { admitCollectionReleaseJson } from "@bernouy/repository/collections";
import {
    LocalWorkflowReleases,
    LocalArtifactFiles,
    LocalCollectionRepository,
    LocalContractReleases,
    LocalProviderReleases,
    LocalRepositoryYanks,
} from "@bernouy/repository/repository/filesystem";
import {
    type PublicationAsset,
    type PublicationEnvelope,
    type RemoteCoordinate,
} from "@bernouy/repository/repository/publication";

export type LocalPushReads = {
    readonly collections: LocalCollectionRepository;
    contractCatalogue(): Promise<ReleaseCatalogue>;
};

export async function loadLocal(root: string, coordinate: RemoteCoordinate, reads: LocalPushReads) {
    const yanks = new LocalRepositoryYanks(root);
    if (await yanks.get(coordinate.kind, coordinate.publisherId, coordinate.id, coordinate.version)) {
        throw new Error("A locally yanked release cannot be pushed");
    }
    if (coordinate.kind === "source") {
        const catalogue = new LocalSourceReleases(root);
        const source = await catalogue.get(coordinate.id, coordinate.version);
        if (!source || source.release.publisherId !== coordinate.publisherId) {
            throw new Error("Local source release not found");
        }
        const definitions = [
            ...(source.release.documentation ?? []).map((document) => ({ id: `docs/${document.path}` })),
            ...(source.release.fixtureAssets ?? []),
        ];
        const assets = await Promise.all(
            definitions.map(async ({ id }) => {
                const bytes = await catalogue.readAsset(source.digest, id);
                if (!bytes) {
                    throw new Error("Local Source asset missing");
                }
                return { id, bytes };
            }),
        );
        return {
            digest: source.digest,
            envelope: { kind: "source" as const, canonicalJson: source.canonicalJson, assets },
        };
    }
    if (coordinate.kind === "collection") {
        const artifact = await reads.collections.get(coordinate.publisherId, coordinate.id, coordinate.version);
        if (!artifact) {
            throw new Error("Local collection release not found");
        }
        const sources = await new FilesystemRepositorySourceStore(root).get(
            coordinate.publisherId,
            coordinate.id,
            coordinate.version,
        );
        if (sources && sources.releaseDigest !== artifact.digest) {
            throw new Error("Local source snapshot does not match its release");
        }
        return {
            digest: artifact.digest,
            envelope: {
                kind: coordinate.kind,
                canonicalJson: artifact.canonicalJson,
                ...(sources ? { sourceJson: sources.sourceJson } : {}),
                assets: sources ? collectionSourceAssets(sources.sourceJson, artifact.assets) : artifact.assets,
            } satisfies PublicationEnvelope,
        };
    }
    const files = new LocalArtifactFiles(root);
    const type =
        coordinate.kind === "contract" ? "contracts" : coordinate.kind === "workflow" ? "workflows" : "providers";
    const bytes = await files.get(type, coordinate.publisherId, coordinate.id, coordinate.version);
    if (!bytes) {
        throw new Error(`Local ${coordinate.kind} release not found`);
    }
    const canonicalJson = bytes.toString("utf8");
    const contracts = new LocalContractReleases(files, yanks);
    if (coordinate.kind === "contract") {
        const assets = await contractAssets(files, canonicalJson);
        const admission = assets.length
            ? await admitContractBundleJson(canonicalJson, assets)
            : await admitContractReleaseJson(canonicalJson);
        const record = await (await reads.contractCatalogue()).get(coordinate.id, coordinate.version);
        assertDigest(admission.digest, record!.admission.digest);
        return {
            digest: admission.digest,
            envelope: {
                kind: coordinate.kind,
                canonicalJson,
                assets,
            } satisfies PublicationEnvelope,
        };
    }
    if (coordinate.kind === "workflow") {
        const admission = await new LocalWorkflowReleases(
            files,
            { catalogue: async () => new SourceApiCatalogue(new LocalSourceReleases(root)) },
            yanks,
        ).getMetadata(coordinate.publisherId, coordinate.id, coordinate.version);
        if (!admission || admission.canonicalJson !== canonicalJson) {
            throw new Error("Local workflow release is corrupt");
        }
        return {
            digest: admission.digest,
            envelope: { kind: coordinate.kind, canonicalJson, assets: [] } satisfies PublicationEnvelope,
        };
    }
    const record = await (await new LocalProviderReleases(files, contracts, yanks).catalogue()).get(
        coordinate.id,
        coordinate.version,
    );
    return {
        digest: record!.admission.digest,
        envelope: { kind: coordinate.kind, canonicalJson, assets: [] } satisfies PublicationEnvelope,
    };
}

export async function storeLocal(
    root: string,
    remote: PublicationEnvelope & { expectedDigest: string },
): Promise<boolean> {
    const files = new LocalArtifactFiles(root);
    const yanks = new LocalRepositoryYanks(root);
    const contracts = new LocalContractReleases(files, yanks);
    if (remote.kind === "source") {
        const sources = new LocalSourceReleases(root);
        const admission = await admitSourceReleaseJson(
            remote.canonicalJson,
            sources,
            remote.assets,
            remote.expectedDigest,
        );
        return (await sources.publish(admission)).added;
    }
    if (remote.kind === "collection") {
        const admission = await admitCollectionReleaseJson(remote.canonicalJson, remote.assets, {
            contracts: new SourceApiCatalogue(new LocalSourceReleases(root)),
        });
        assertDigest(admission.digest, remote.expectedDigest);
        return new LocalCollectionRepository(root).store(admission);
    }
    if (remote.kind === "contract") {
        const admission = remote.assets.length
            ? await admitContractBundleJson(remote.canonicalJson, remote.assets)
            : await admitContractReleaseJson(remote.canonicalJson);
        assertDigest(admission.digest, remote.expectedDigest);
        return (await contracts.publish(remote.canonicalJson, remote.assets)).added;
    }
    if (remote.kind === "workflow") {
        if (remote.assets.length) {
            throw new Error("Workflow manifests cannot contain executable assets");
        }
        const admission = admitWorkflowManifest(remote.canonicalJson);
        assertDigest(admission.digest, remote.expectedDigest);
        return (
            await new LocalWorkflowReleases(
                files,
                { catalogue: async () => new SourceApiCatalogue(new LocalSourceReleases(root)) },
                yanks,
            ).publish(remote.canonicalJson)
        ).added;
    }
    const admission = await admitProviderManifestJson(remote.canonicalJson, await contracts.catalogue());
    assertDigest(admission.digest, remote.expectedDigest);
    return (await new LocalProviderReleases(files, contracts, yanks).release(remote.canonicalJson)).added;
}

async function contractAssets(files: LocalArtifactFiles, canonicalJson: string): Promise<PublicationAsset[]> {
    return contractAssetDefinitions(parseContractReleaseJson(canonicalJson)).map((asset) => ({
        id: asset.id,
        bytes: files.fixtureBlob(canonicalJson, asset.id),
    }));
}

function assertDigest(actual: string, expected: string): void {
    if (actual !== expected) {
        throw new Error(`Repository digest mismatch: expected ${expected}, received ${actual}`);
    }
}
