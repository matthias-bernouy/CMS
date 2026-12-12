import { InMemorySourceCatalogue } from "../memory";
import { planSourcePublications } from "../plan";
import { createHash } from "node:crypto";
import { LocalArtifactFiles } from "repository/repository/filesystem/artifacts/files";
import { admitSourceReleaseJson } from "@bernouy/ulvia-sources";
import { admitProviderManifestJson } from "@bernouy/ulvia-sources/execution";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { InMemoryReleaseCatalogue } from "repository/contracts/default-implementation/memory/InMemoryReleaseCatalogue";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type {
    ProviderRepositorySource,
    RepositoryArtifactReference,
    RepositoryArtifactKind,
} from "repository/providers/sources/interfaces";
import { LocalSourceReleases } from "../filesystem";

/** Explicit image-owned adapter: legacy execution engines see projections, never separate publications. */
export class SourceExecutionRepository implements ProviderRepositorySource {
    private readonly sources: LocalSourceReleases;
    private readonly files: LocalArtifactFiles;
    private pending?: ReturnType<SourceExecutionRepository["snapshot"]>;
    constructor(
        readonly id: string,
        root: string,
        private readonly hostMetadata: () => Promise<string>,
    ) {
        this.sources = new LocalSourceReleases(root);
        this.files = new LocalArtifactFiles(root);
    }

    private async snapshot() {
        const sources: AdmittedSourceRelease[] = [];
        let after: string | undefined;
        do {
            const page = await this.sources.page({ after, limit: 100 });
            sources.push(...page.items);
            if (sources.length > 512) {
                throw new TypeError("Image source catalogue exceeds its bound");
            }
            after = page.nextCursor;
        } while (after);
        const catalogue = new InMemoryReleaseCatalogue();
        const pending = [...sources];
        while (pending.length) {
            const index = pending.findIndex(
                (source) =>
                    !source.release.extends ||
                    !pending.some(
                        ({ release }) =>
                            release.sourceId === source.release.extends!.sourceId &&
                            release.version === source.release.extends!.version,
                    ),
            );
            if (index < 0) {
                throw new TypeError("Cyclic source execution metadata");
            }
            const source = pending.splice(index, 1)[0]!;
            const api = (await sourceExecutionProjection(source)).api;
            await catalogue.restore(api.canonicalJson, api.digest, source.release.publishedAt);
        }
        const manifest = await admitProviderManifestJson(await this.hostMetadata(), catalogue);
        for (const claim of manifest.manifest.implementations) {
            const source = sources.find(
                ({ release }) => release.sourceId === claim.contractId && release.version === claim.version,
            );
            if (!source?.release.connection || (await sourceExecutionProjection(source)).api.digest !== claim.digest) {
                throw new TypeError("Image host claims an unsupported source");
            }
        }
        return { sources, catalogue, manifest };
    }

    private current() {
        return (this.pending ??= this.snapshot());
    }

    private hydrated?: Promise<readonly AdmittedSourceRelease[]>;
    readSourceReleases() {
        return (this.hydrated ??= this.hydrate());
    }
    private async hydrate() {
        const result: AdmittedSourceRelease[] = [];
        for (const source of (await this.current()).sources) {
            const ids = [
                ...(source.release.documentation ?? []).map(({ path }) => `docs/${path}`),
                ...(source.release.fixtureAssets ?? []).map(({ id }) => id),
            ];
            const assets = await Promise.all(
                ids.map(async (id) => {
                    const bytes = await this.readAsset(source, id);
                    if (!bytes) {
                        throw new TypeError("Image Source asset is absent");
                    }
                    return { id, bytes };
                }),
            );
            result.push(await admitSourceReleaseJson(source.canonicalJson, this.sources, assets, source.digest));
        }
        return Object.freeze(await planSourcePublications(new InMemorySourceCatalogue(), result));
    }

    async list(kind: RepositoryArtifactKind) {
        const { sources, manifest } = await this.current();
        if (kind === "provider-manifest") {
            return [
                {
                    repositoryId: this.id,
                    kind,
                    publisherId: manifest.manifest.provenance.publisherId,
                    id: manifest.manifest.providerId,
                    version: manifest.manifest.version,
                    digest: manifest.digest,
                    name: manifest.manifest.name,
                },
            ];
        }
        if (kind !== "contract") {
            throw new TypeError("Unknown private execution projection");
        }
        return Promise.all(
            sources.map(async (source) => ({
                repositoryId: this.id,
                kind,
                publisherId: source.release.publisherId,
                id: source.release.sourceId,
                version: source.release.version,
                digest: (await sourceExecutionProjection(source)).api.digest,
                name: source.release.name,
            })),
        );
    }

    async get(reference: RepositoryArtifactReference): Promise<Uint8Array> {
        const { sources, manifest } = await this.current();
        if (reference.kind === "provider-manifest") {
            if (
                reference.id !== manifest.manifest.providerId ||
                reference.version !== manifest.manifest.version ||
                reference.publisherId !== manifest.manifest.provenance.publisherId ||
                reference.digest !== manifest.digest
            ) {
                throw new TypeError("Execution host reference mismatch");
            }
            return new TextEncoder().encode(manifest.canonicalJson);
        }
        const source = sources.find(
            ({ release }) =>
                release.sourceId === reference.id &&
                release.version === reference.version &&
                release.publisherId === reference.publisherId,
        );
        const api = source ? (await sourceExecutionProjection(source)).api : null;
        if (reference.kind !== "contract" || !api || api.digest !== reference.digest) {
            throw new TypeError("Source execution reference mismatch");
        }
        return new TextEncoder().encode(api.canonicalJson);
    }

    private async readAsset(source: AdmittedSourceRelease, id: string): Promise<Blob | null> {
        const definition = id.startsWith("docs/")
            ? source.release.documentation?.find(({ path }) => `docs/${path}` === id)
            : source.release.fixtureAssets?.find((asset) => asset.id === id);
        if (!definition) {
            return null;
        }
        const bytes = await this.files.fixture(source.canonicalJson, id, "sources", definition.byteLength);
        if (`sha256:${createHash("sha256").update(bytes).digest("hex")}` !== definition.digest) {
            throw new TypeError("Image Source asset digest mismatch");
        }
        return new Blob([new Uint8Array(bytes)]);
    }

    async getAsset(reference: RepositoryArtifactReference, assetId: string, maxBytes: number): Promise<Uint8Array> {
        await this.get(reference);
        if (reference.kind !== "contract" || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 128 * 1024) {
            throw new TypeError("Invalid execution document request");
        }
        const source = (await this.current()).sources.find(
            ({ release }) => release.sourceId === reference.id && release.version === reference.version,
        )!;
        const asset = await this.readAsset(source, assetId);
        if (!asset || asset.size > maxBytes) {
            throw new TypeError("Source execution asset is absent or exceeds its bound");
        }
        return new Uint8Array(await asset.arrayBuffer());
    }
}
