import { VerifiedArtifactCache } from "@bernouy/ulvia-sources/language/catalogue";
import { sha256Digest } from "@bernouy/binary-media";
import { verifySourceReleaseGraphJson } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { resourcePublisher, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { catalogueListOutputSchema } from "repository/application/registry/schemas/catalogue/listing";
import { readCataloguePages } from "repository/repository-http/cataloguePages";
import { getRepositoryBytes } from "repository/repository-http/getBytes";
import type { RepositoryFetch } from "repository/repository-http/getBytes";
import type { PublishedSourceReader } from "./published";

export function httpSourceReader(base: URL, request?: RepositoryFetch): PublishedSourceReader {
    const cache = new VerifiedArtifactCache<AdmittedSourceRelease>();
    let pins = new Map<string, string>();
    const path = (id: string, version: string) =>
        `v1/releases/source/${[resourcePublisher(id), id, version].map(encodeURIComponent).join("/")}`;
    type Budget = { signal: AbortSignal; take(bytes: number): void };
    function budget(signal?: AbortSignal): Budget {
        let bytes = 0;
        return {
            signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
            take(size) {
                bytes += size;
                if (bytes > 32 * 1024 * 1024) {
                    throw new TypeError("Source metadata read budget exceeded");
                }
            },
        };
    }
    const get = async (
        id: string,
        version: string,
        signal?: AbortSignal,
        shared?: Budget,
        pin?: string,
    ): Promise<AdmittedSourceRelease> => {
        const limits = shared ?? budget(signal);
        limits.signal.throwIfAborted();
        const expected = pin ?? pins.get(`${id}\0${version}`);
        const load = async () => {
            const bytes = await getRepositoryBytes(base, path(id, version), "Source", {
                request,
                signal: limits.signal,
            });
            limits.take(bytes.byteLength);
            const digest = expected ?? (await sha256Digest(bytes));
            return verifySourceReleaseGraphJson(bytes, digest, async (parent) => {
                limits.signal.throwIfAborted();
                const bytes = await getRepositoryBytes(base, path(parent.sourceId, parent.version), "Source", {
                    request,
                    signal: limits.signal,
                });
                limits.take(bytes.byteLength);
                return bytes;
            });
        };
        const source = expected ? await cache.get(expected, load) : await load();
        limits.signal.throwIfAborted();
        if (source.release.sourceId !== id || source.release.version !== version) {
            throw new TypeError("Source response coordinate mismatch");
        }
        return source;
    };
    return {
        get,
        async list() {
            const controller = new AbortController();
            const limits = budget(controller.signal);
            const refs = await readCataloguePages(
                async (cursor) => {
                    const bytes = await getRepositoryBytes(base, "v1/catalogue", "Source", {
                        request,
                        signal: limits.signal,
                        query: { kind: "source", limit: 100, ...(cursor ? { cursor } : {}) },
                    });
                    limits.take(bytes.byteLength);
                    const page = catalogueListOutputSchema.parse(parseStrictJson(bytes, 8 * 1024 * 1024, 64));
                    if (page.releases.some((entry) => entry.kind !== "source")) {
                        throw new TypeError("Expected Source catalogue entries");
                    }
                    return { entries: page.releases, ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) };
                },
                (entry) => `${entry.publisherId}\0${entry.id}\0${entry.version}`,
                "source",
            );
            if (refs.length > 512) {
                throw new TypeError("Source catalogue exceeds its execution bound");
            }
            const nextPins = new Map(refs.map((ref) => [`${ref.id}\0${ref.version}`, ref.digest]));
            const sources = new Array<AdmittedSourceRelease>(refs.length);
            let bytes = 0;
            let cursor = 0;
            const worker = async () => {
                while (cursor < refs.length) {
                    limits.signal.throwIfAborted();
                    const index = cursor++;
                    const ref = refs[index]!;
                    const source = await get(ref.id, ref.version, limits.signal, limits, ref.digest);
                    if (source.release.publisherId !== ref.publisherId || source.digest !== ref.digest) {
                        throw new TypeError("Source catalogue identity mismatch");
                    }
                    bytes += source.canonicalJson.length * 2;
                    if (bytes > 32 * 1024 * 1024) {
                        throw new TypeError("Source catalogue byte budget exceeded");
                    }
                    sources[index] = source;
                }
            };
            const workers = Array.from({ length: Math.min(4, refs.length) }, worker);
            try {
                await Promise.all(workers);
            } catch (error) {
                controller.abort(error);
                await Promise.allSettled(workers);
                throw error;
            }
            pins = nextPins;
            return sources;
        },
        async asset(source, id, limit, signal) {
            const definition = id.startsWith("docs/")
                ? source.release.documentation?.find(({ path }) => `docs/${path}` === id)
                : source.release.fixtureAssets?.find((asset) => asset.id === id);
            if (!definition || definition.byteLength > limit) {
                return null;
            }
            const bytes = await getRepositoryBytes(
                base,
                `v1/assets/source/${[source.release.publisherId, source.release.sourceId, source.release.version, id].map(encodeURIComponent).join("/")}`,
                "Source asset",
                { request, signal, maxBytes: definition.byteLength },
            );
            if (bytes.byteLength !== definition.byteLength || (await sha256Digest(bytes)) !== definition.digest) {
                throw new TypeError("Source asset digest mismatch");
            }
            return bytes;
        },
    };
}
