import { LocalRepositoryYanks } from "repository/repository/filesystem/yanks";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { planSourcePublications } from "./plan";
import { sourceCoordinates, indexSource, sourceDigestCoordinate } from "./filesystemIndex";
import { admitSourceReleaseJson, verifyStoredSourceReleaseJson } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { resourcePublisher } from "@bernouy/ulvia-sources/language/protocol";
import type { ReleaseDigest } from "@bernouy/ulvia-sources/language";
import { createHash } from "node:crypto";
import { LocalArtifactFiles } from "repository/repository/filesystem/artifacts/files";
import type { SourceCatalogue } from "./interfaces";
import { sourceCoordinate } from "./evolution";

type MetadataRead = { pending: Set<string>; cache: Map<string, AdmittedSourceRelease>; bytes: number };

/** Host serializes publication with the repository write lock; artifacts become visible after assets. */
export class LocalSourceReleases implements SourceCatalogue {
    private readonly files: LocalArtifactFiles;
    constructor(private readonly root: string) {
        this.files = new LocalArtifactFiles(root);
    }

    async revision() {
        return `sha256:${createHash("sha256")
            .update(
                JSON.stringify([
                    await sourceCoordinates(this.root),
                    await new LocalRepositoryYanks(this.root).entries("source"),
                ]),
            )
            .digest("hex")}`;
    }
    async isAvailable(sourceId: string, version: string) {
        return !(await new LocalRepositoryYanks(this.root).get(
            "source",
            resourcePublisher(sourceId),
            sourceId,
            version,
        ));
    }
    async findByApiDigest(digest: string) {
        const pin = await sourceDigestCoordinate(this.root, digest, true);
        const source = pin ? await this.get(pin.sourceId, pin.version) : null;
        if (source && (await sourceExecutionProjection(source)).api.digest !== digest) {
            throw new TypeError("Source API index disagrees with its admission");
        }
        return source;
    }
    async get(sourceId: string, version: string): Promise<AdmittedSourceRelease | null> {
        return this.load(sourceId, version, { pending: new Set(), cache: new Map(), bytes: 0 });
    }

    private async load(id: string, version: string, state: MetadataRead): Promise<AdmittedSourceRelease | null> {
        const { pending, cache } = state;
        const key = `${id}\0${version}`;
        if (cache.has(key)) {
            return cache.get(key)!;
        }
        if (pending.has(key) || pending.size >= 24) {
            throw new TypeError("Cyclic or oversized persisted source lineage");
        }
        const bytes = await this.files.get("sources", resourcePublisher(id), id, version);
        if (!bytes) {
            return null;
        }
        state.bytes += bytes.byteLength;
        if (state.bytes > 32 * 1024 * 1024) {
            throw new TypeError("Source metadata read exceeds its 32 MiB budget including ancestors");
        }
        pending.add(key);
        const admission = await verifyStoredSourceReleaseJson(
            bytes,
            `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
            { get: (id, version) => this.load(id, version, state) },
        );
        if (admission.release.sourceId !== id || admission.release.version !== version) {
            throw new TypeError("Persisted source coordinate mismatch");
        }
        pending.delete(key);
        cache.set(key, admission);
        return admission;
    }

    async publish(source: AdmittedSourceRelease) {
        await planSourcePublications(this, [source]);
        const assets = [...(source.fixtureAssets ?? []), ...(source.documentationAssets ?? [])];
        const admission = await admitSourceReleaseJson(source.canonicalJson, this, assets, source.digest);
        const existing = await this.get(admission.release.sourceId, admission.release.version);
        if (existing) {
            if (existing.digest !== admission.digest) {
                throw new TypeError("Immutable source coordinate already has different bytes");
            }
            return { added: false, admission: existing };
        }
        const { publisherId, sourceId, version } = admission.release;
        await indexSource(this.root, admission);
        const added = await this.files.store(
            "sources",
            publisherId,
            sourceId,
            version,
            admission.canonicalJson,
            assets,
        );
        return { added, admission };
    }

    async page(input: { sourceId?: string; after?: string; limit: number }) {
        if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100) {
            throw new TypeError("Invalid source catalogue page size");
        }
        const rows = (await sourceCoordinates(this.root, input.sourceId)).filter(
            ({ id, version }) => !input.after || `${id}\0${version}` > input.after,
        );
        const state: MetadataRead = { pending: new Set(), cache: new Map(), bytes: 0 };
        const items = [];
        for (const { id, version } of rows.slice(0, input.limit)) {
            const source = await this.load(id, version, state);
            if (!source) {
                throw new TypeError("Source coordinate disappeared during pagination");
            }
            items.push(source);
        }
        return { items, ...(rows.length > items.length ? { nextCursor: sourceCoordinate(items.at(-1)!) } : {}) };
    }

    async readAsset(digest: ReleaseDigest, assetId: string): Promise<Blob | null> {
        const coordinate = await sourceDigestCoordinate(this.root, digest);
        if (!coordinate) {
            return null;
        }
        const source = await this.get(coordinate.sourceId, coordinate.version);
        if (!source) {
            return null;
        }
        if (source.digest !== digest) {
            throw new TypeError("Source digest index points to different bytes");
        }
        const definition = assetId.startsWith("docs/")
            ? source.release.documentation?.find(({ path }) => `docs/${path}` === assetId)
            : source.release.fixtureAssets?.find(({ id }) => id === assetId);
        if (!definition) {
            return null;
        }
        const bytes = await this.files.fixture(source.canonicalJson, assetId, "sources", definition.byteLength);
        if (`sha256:${createHash("sha256").update(bytes).digest("hex")}` !== definition.digest) {
            throw new TypeError("Source asset digest mismatch");
        }
        return new Blob([new Uint8Array(bytes)]);
    }
}
