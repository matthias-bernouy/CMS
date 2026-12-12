import { LocalSourceReleases } from "repository/repository/sources/releases/filesystem";
import { LocalWorkflowReleases } from "../../filesystem/artifacts/workflows";
import { RepositoryDiscoveryError } from "../core/errors";
import { latestReleaseRows } from "../core/corpus";
import { sha256Digest } from "@bernouy/binary-media";
import { FilesystemRepositoryCatalogueIndex } from "../../filesystem/catalogueIndex";
import type { RepositoryCatalogueEntry } from "../../filesystem/catalogueIndex";
import { LocalCollectionRepository } from "../../filesystem/artifacts/collections";
import { LocalArtifactFiles } from "../../filesystem/artifacts/files";
import { SourceApiCatalogue } from "repository/repository/sources/releases/projections/catalogue";
import { resolveSource } from "@bernouy/ulvia-sources";
import { collectionRows, sourceRow, workflowRow } from "./rows";
import type { RepositorySearchSnapshot, RepositorySearchRow } from "../interfaces";

/** Derived metadata only: never reads collection assets or contract documentation bodies. */
export class FilesystemRepositorySearchSource {
    private readonly sources: LocalSourceReleases;
    private readonly collections: LocalCollectionRepository;
    private readonly workflows: LocalWorkflowReleases;
    private current?: {
        catalogues: readonly (readonly RepositoryCatalogueEntry[])[];
        snapshot: RepositorySearchSnapshot;
    };
    private flight?: Promise<RepositorySearchSnapshot>;
    constructor(
        root: string,
        private readonly index: FilesystemRepositoryCatalogueIndex,
    ) {
        const files = new LocalArtifactFiles(root);
        this.sources = new LocalSourceReleases(root);
        this.collections = new LocalCollectionRepository(root);
        this.workflows = new LocalWorkflowReleases(files, {
            catalogue: async () => new SourceApiCatalogue(this.sources),
        });
    }
    async load(): Promise<RepositorySearchSnapshot> {
        const catalogues = await Promise.all([
            this.index.list("collections"),
            this.index.list("workflows"),
            this.index.list("sources"),
        ]);
        if (this.current && catalogues.every((catalogue, index) => catalogue === this.current!.catalogues[index])) {
            return this.current.snapshot;
        }
        if (this.flight) {
            await this.flight;
            return this.load();
        }
        this.flight = (async () => {
            const revision = await sha256Digest(new TextEncoder().encode(JSON.stringify(catalogues)));
            if (this.current?.snapshot.revision === revision) {
                this.current = { catalogues, snapshot: this.current.snapshot };
                return this.current.snapshot;
            }
            const snapshot = await this.build(catalogues, revision);
            this.current = { catalogues, snapshot };
            return snapshot;
        })().finally(() => {
            this.flight = undefined;
        });
        return this.flight;
    }
    private async build(
        catalogues: readonly (readonly RepositoryCatalogueEntry[])[],
        revision: string,
    ): Promise<RepositorySearchSnapshot> {
        const kinds = ["collection", "workflow", "source"] as const;
        const idKeys = ["collectionId", "workflowId", "sourceId"] as const;
        const selected = catalogues.map((entries, index) =>
            latestReleaseRows(
                entries.map((entry) => ({
                    entry,
                    reference: {
                        kind: kinds[index]!,
                        publisherId: entry.publisherId as string,
                        id: entry[idKeys[index]!] as string,
                        version: entry.version as string,
                        digest: entry.digest as string,
                    },
                })),
            ).map(({ entry }) => entry),
        );
        if (selected.reduce((sum, entries) => sum + entries.length, 0) > 4096) {
            throw new RepositoryDiscoveryError("CATALOGUE_TOO_LARGE", "Repository search release budget exceeded");
        }
        const rows: RepositorySearchRow[] = [];
        let size = 0;
        const append = (items: readonly RepositorySearchRow[]) => {
            for (const row of items) {
                size += JSON.stringify(row).length * 2;
                if (rows.length >= 16384 || size > 32 * 1024 * 1024) {
                    throw new RepositoryDiscoveryError(
                        "CATALOGUE_TOO_LARGE",
                        "Repository search corpus budget exceeded",
                    );
                }
                rows.push(row);
            }
        };
        for (const entry of selected[0]!) {
            const artifact = await this.collections.getMetadata(
                entry.publisherId as string,
                entry.collectionId as string,
                entry.version as string,
            );
            if (!artifact || artifact.digest !== entry.digest) {
                throw new RepositoryDiscoveryError("RELEASE_MISMATCH", "Collection catalogue changed while indexing");
            }
            append(collectionRows(artifact.release, artifact.digest));
        }
        for (const entry of selected[1]!) {
            const artifact = await this.workflows.getMetadata(entry.publisherId, entry.workflowId!, entry.version);
            if (!artifact || artifact.digest !== entry.digest) {
                throw new RepositoryDiscoveryError("RELEASE_MISMATCH", "Workflow catalogue changed while indexing");
            }
            append([workflowRow(artifact.manifest, artifact.digest)]);
        }
        for (const entry of selected[2]!) {
            const source = await this.sources.get(entry.sourceId!, entry.version);
            if (!source || source.digest !== entry.digest) {
                throw new RepositoryDiscoveryError("RELEASE_MISMATCH", "Source catalogue changed while indexing");
            }
            append([sourceRow(await resolveSource(this.sources, source))]);
        }
        return { revision, rows };
    }
}
