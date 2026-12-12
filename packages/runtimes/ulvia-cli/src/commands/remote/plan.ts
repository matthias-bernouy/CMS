import { LocalSourceReleases, InMemorySourceCatalogue, planSourcePublications } from "@bernouy/repository/sources";
import { loadLocal } from "./storage";
import { admitSourceReleaseJson } from "@bernouy/ulvia-sources";
import type { LocalCollectionRepository } from "@bernouy/repository/repository/filesystem";
import {
    LocalWorkflowReleases,
    LocalArtifactFiles,
    LocalContractReleases,
    LocalProviderReleases,
    LocalRepositoryYanks,
} from "@bernouy/repository/repository/filesystem";
import type { RemoteCoordinate } from "@bernouy/repository/repository/publication";
import { orderCollections, orderContracts } from "./ordering";

export async function allLocalCoordinates(
    root: string,
    collections: LocalCollectionRepository,
): Promise<readonly RemoteCoordinate[]> {
    const files = new LocalArtifactFiles(root);
    const yanks = new LocalRepositoryYanks(root);
    const contracts = new LocalContractReleases(files, yanks);
    const coordinates: RemoteCoordinate[] = [];
    const sources = new LocalSourceReleases(root);
    const admissions = [];
    let after: string | undefined;
    do {
        const page = await sources.page({ limit: 100, after });
        for (const source of page.items) {
            const coordinate = {
                kind: "source" as const,
                publisherId: source.release.publisherId,
                id: source.release.sourceId,
                version: source.release.version,
            };
            if (await yanks.get("source", coordinate.publisherId, coordinate.id, coordinate.version)) {
                continue;
            }
            const local = await loadLocal(root, coordinate, {
                collections,
                contractCatalogue: () => contracts.catalogue(),
            });
            admissions.push(
                await admitSourceReleaseJson(source.canonicalJson, sources, local.envelope.assets, source.digest),
            );
            if (admissions.length > 256) {
                throw new TypeError("Source push batch exceeds its bound");
            }
        }
        after = page.nextCursor;
    } while (after);
    for (const { release } of await planSourcePublications(new InMemorySourceCatalogue(), admissions)) {
        coordinates.push({
            kind: "source",
            publisherId: release.publisherId,
            id: release.sourceId,
            version: release.version,
        });
    }

    for (const record of await orderContracts(await (await contracts.catalogue()).list())) {
        if (!record.yank) {
            const { publisherId, contractId: id, version } = record.admission.release;
            coordinates.push({ kind: "contract", publisherId, id, version });
        }
    }
    for (const record of await (await new LocalProviderReleases(files, contracts, yanks).catalogue()).list()) {
        if (!record.yank) {
            const { provenance, providerId: id, version } = record.admission.manifest;
            coordinates.push({
                kind: "provider-manifest",
                publisherId: provenance.publisherId,
                id,
                version,
            });
        }
    }
    for (const { release } of orderCollections(await collections.listMetadata())) {
        const coordinate: RemoteCoordinate = {
            kind: "collection",
            publisherId: release.publisherId,
            id: release.collectionId,
            version: release.version,
        };
        if (!(await yanks.get(coordinate.kind, coordinate.publisherId, coordinate.id, coordinate.version))) {
            coordinates.push(coordinate);
        }
    }
    for (const { manifest } of await new LocalWorkflowReleases(files, contracts, yanks).listMetadata()) {
        coordinates.push({
            kind: "workflow",
            publisherId: manifest.publisherId,
            id: manifest.workflowId,
            version: manifest.version,
        });
    }
    return coordinates;
}
