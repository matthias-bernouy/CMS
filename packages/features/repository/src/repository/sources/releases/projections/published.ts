import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { sha256Digest } from "@bernouy/binary-media";
import { admitSourceReleaseJson } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { validProviderReference, validProviderRepositoryId } from "repository/providers/sources/parseCatalogue";
import type {
    ProviderRepositorySource,
    RepositoryArtifactReference,
    RepositoryArtifactKind,
    RepositoryArtifactEntry,
} from "repository/providers/sources/interfaces";

export interface PublishedSourceReader {
    list(): Promise<readonly AdmittedSourceRelease[]>;
    get(id: string, version: string, signal?: AbortSignal): Promise<AdmittedSourceRelease | null>;
    asset(source: AdmittedSourceRelease, id: string, limit: number, signal?: AbortSignal): Promise<Uint8Array | null>;
}

/** Internal views preserve engine ports while repositories publish one canonical Source only. */
export class PublishedSourceRepository implements ProviderRepositorySource {
    constructor(
        readonly id: string,
        private readonly reader: PublishedSourceReader,
    ) {
        if (!validProviderRepositoryId(id)) {
            throw new TypeError("Invalid source repository ID");
        }
    }
    async list(kind: RepositoryArtifactKind): Promise<readonly RepositoryArtifactEntry[]> {
        if (kind !== "contract" && kind !== "provider-manifest") {
            throw new TypeError("Invalid execution view kind");
        }
        const sources = await this.reader.list();
        if (
            sources.length > 512 ||
            sources.reduce((sum, source) => sum + source.canonicalJson.length * 2, 0) > 32 * 1024 * 1024
        ) {
            throw new TypeError("Source execution catalogue exceeds its metadata bound");
        }
        const result = [];
        for (const source of sources) {
            const projection = await view(source, kind);
            if (projection) {
                result.push({
                    repositoryId: this.id,
                    kind,
                    publisherId: source.release.publisherId,
                    id: source.release.sourceId,
                    version: source.release.version,
                    digest: projection.digest,
                    name: source.release.name,
                    ...(source.release.description ? { description: source.release.description } : {}),
                    ...(source.release.connection?.links ? { links: source.release.connection.links } : {}),
                });
            }
        }
        return result;
    }
    private async resolve(reference: RepositoryArtifactReference) {
        if (!validProviderReference(reference)) {
            throw new TypeError("Invalid Source execution reference");
        }
        const source = await this.reader.get(reference.id, reference.version);
        const projection = source ? await view(source, reference.kind) : null;
        if (
            !source ||
            source.release.publisherId !== reference.publisherId ||
            !projection ||
            projection.digest !== reference.digest
        ) {
            throw new TypeError("Source execution view coordinate or digest mismatch");
        }
        return { source, projection };
    }
    async get(reference: RepositoryArtifactReference) {
        return new TextEncoder().encode((await this.resolve(reference)).projection.canonicalJson);
    }
    async getAsset(reference: RepositoryArtifactReference, id: string, limit: number) {
        const { source } = await this.resolve(reference);
        if (
            reference.kind !== "contract" ||
            !id.startsWith("docs/") ||
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > 128 * 1024
        ) {
            throw new TypeError("Invalid Source documentation request");
        }
        const bytes = await this.reader.asset(source, id, limit);
        if (!bytes) {
            throw new TypeError("Source document is unavailable");
        }
        return bytes;
    }
    async loadSourceRelease(reference: RepositoryArtifactReference): Promise<readonly AdmittedSourceRelease[]> {
        const { source } = await this.resolve(reference);
        const signal = AbortSignal.timeout(30_000);
        const result: AdmittedSourceRelease[] = [];
        const active = new Set<string>();
        let bytes = 0;
        const load = async (current: AdmittedSourceRelease): Promise<void> => {
            signal.throwIfAborted();
            if (active.has(current.digest) || active.size >= 24) {
                throw new TypeError("Invalid Source import lineage");
            }
            active.add(current.digest);
            const pin = current.release.extends;
            if (pin) {
                const parent = await this.reader.get(pin.sourceId, pin.version, signal);
                if (!parent || parent.digest !== pin.digest) {
                    throw new TypeError("Exact parent Source is unavailable");
                }
                await load(parent);
            }
            const definitions = [
                ...(current.release.documentation ?? []).map((document) => ({
                    ...document,
                    id: `docs/${document.path}`,
                })),
                ...(current.release.fixtureAssets ?? []),
            ];
            const assets = [];
            for (const asset of definitions) {
                bytes += asset.byteLength;
                if (bytes > 100 * 1024 * 1024) {
                    throw new TypeError("Source import asset budget exceeded");
                }
                const content = await this.reader.asset(current, asset.id, asset.byteLength, signal);
                if (!content) {
                    throw new TypeError("Source import asset is unavailable");
                }
                assets.push({ id: asset.id, bytes: content });
            }
            result.push(
                await admitSourceReleaseJson(
                    current.canonicalJson,
                    {
                        get: async (id, version) =>
                            result.find(({ release }) => release.sourceId === id && release.version === version) ??
                            null,
                    },
                    assets,
                    current.digest,
                ),
            );
            active.delete(current.digest);
        };
        await load(source);
        return result;
    }
}
async function view(source: AdmittedSourceRelease, kind: RepositoryArtifactKind) {
    const projection = await sourceExecutionProjection(source);
    if (kind === "contract") {
        return projection.api;
    }
    if (kind !== "provider-manifest" || !projection.provider) {
        return null;
    }
    const canonicalJson = canonicalizeIJson(projection.provider);
    return { canonicalJson, digest: await sha256Digest(new TextEncoder().encode(canonicalJson)) };
}
