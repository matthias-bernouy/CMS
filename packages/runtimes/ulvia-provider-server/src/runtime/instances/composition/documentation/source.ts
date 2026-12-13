import { DocumentationError } from "@bernouy/documentation";
import type { DocumentationSource, DocumentationScope } from "@bernouy/documentation";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { resolveSource } from "@bernouy/ulvia-sources";
import { assertSourceScope, parseSourceSelections } from "@bernouy/ulvia-sources/runtime";
import type { SourceScope, SourceSelectionReader } from "@bernouy/ulvia-sources/runtime";
import type { SourceCatalogue } from "@bernouy/repository/sources";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

/** Native selection heads fence bounded immutable metadata. No installation, execution projection or predecessor lookup. */
export function nativeDocumentationSource(value: {
    scope: SourceScope;
    selections: Pick<SourceSelectionReader, "get" | "current">;
    sources: Pick<SourceCatalogue, "get" | "readAsset">;
}): DocumentationSource {
    assertSourceScope(value.scope, value.scope);
    const scope = Object.freeze({ instanceId: value.scope.instanceId, siteId: value.scope.siteId });
    const selections = {
        get: value.selections.get.bind(value.selections),
        current: value.selections.current.bind(value.selections),
    };
    const sources = {
        get: value.sources.get.bind(value.sources),
        readAsset: value.sources.readAsset.bind(value.sources),
    };
    let cached: DocumentationScope | undefined;
    let pending: { key: string; promise: Promise<DocumentationScope> } | undefined;
    const head = async () => {
        const current = await selections.current(scope);
        if (!current) {
            throw new DocumentationError("CORE_UNAVAILABLE");
        }
        assertSourceScope(scope, current);
        return { current, key: canonicalizeIJson(current) };
    };
    const isCurrent = async (revision: string) => (await head()).key === revision;
    const load = async (key: string, revision: number) => {
        const selected = await selections.get(scope);
        if (!selected || selected.revision !== revision) {
            throw new DocumentationError("REVISION_CONFLICT");
        }
        assertSourceScope(scope, selected);
        const pins = parseSourceSelections(scope, selected.selections);
        const releases = new Map<string, AdmittedSourceRelease>();
        let bytes = 0;
        const reader = {
            get: async (id: string, version: string) => {
                const coordinate = `${id}\0${version}`;
                const existing = releases.get(coordinate);
                if (existing) {
                    return existing;
                }
                if (releases.size >= 128) {
                    throw new DocumentationError("CORE_UNAVAILABLE");
                }
                const source = await sources.get(id, version);
                if (!source) {
                    return null;
                }
                bytes += Buffer.byteLength(source.canonicalJson);
                if (bytes > 32 * 1024 * 1024 || source.release.sourceId !== id || source.release.version !== version) {
                    throw new DocumentationError("CORE_UNAVAILABLE");
                }
                releases.set(coordinate, source);
                return source;
            },
        };
        for (const pin of pins) {
            const source = await reader.get(pin.sourceId, pin.version);
            if (!source || source.digest !== pin.digest) {
                throw new DocumentationError("REVISION_CONFLICT");
            }
            try {
                await resolveSource(reader, source);
            } catch (error) {
                if (error instanceof DocumentationError) {
                    throw error;
                }
                throw new DocumentationError("CORE_UNAVAILABLE");
            }
        }
        if (!(await isCurrent(key))) {
            throw new DocumentationError("REVISION_CONFLICT");
        }
        return Object.freeze({
            revision: key,
            releases: Object.freeze(
                [...releases.values()].map(({ release, digest }) =>
                    Object.freeze({
                        sourceId: release.sourceId,
                        version: release.version,
                        digest,
                        documentation: release.documentation,
                        capabilities: release.capabilities,
                    }),
                ),
            ),
        });
    };
    return {
        async resolve() {
            const { current, key } = await head();
            if (cached?.revision === key) {
                return cached;
            }
            if (pending) {
                if (pending.key !== key) {
                    throw new DocumentationError("CORE_UNAVAILABLE");
                }
                return pending.promise;
            }
            const work = {
                key,
                promise: load(key, current.revision)
                    .then((result) => {
                        cached = result;
                        return result;
                    })
                    .finally(() => {
                        pending = undefined;
                    }),
            };
            pending = work;
            return work.promise;
        },
        isCurrent,
        read: (reference) => sources.readAsset(reference.releaseDigest, `docs/${reference.path}`),
    };
}
