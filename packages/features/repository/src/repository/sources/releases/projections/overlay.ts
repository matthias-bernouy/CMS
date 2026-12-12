import { sha256Digest } from "@bernouy/binary-media";
import { assertAdmittedSource } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { SourceCatalogue } from "../interfaces";
import { SourceApiCatalogue } from "./catalogue";
import { sourceCoordinate } from "../evolution";

/** Request-local read overlay: batch preparation never publishes before all consumers validate. */
export function sourceApiCandidates(base: SourceCatalogue, candidates: readonly AdmittedSourceRelease[]) {
    const values = new Map(
        candidates.map((source) => {
            assertAdmittedSource(source);
            return [sourceCoordinate(source), source] as const;
        }),
    );
    const overlay: SourceCatalogue = {
        ...(base.isAvailable ? { isAvailable: (id: string, version: string) => base.isAvailable!(id, version) } : {}),
        get: async (id, version) => values.get(`${id}\0${version}`) ?? base.get(id, version),
        findByApiDigest: async (digest) => {
            for (const source of candidates) {
                if ((await sourceExecutionProjection(source)).api.digest === digest) {
                    return source;
                }
            }
            return base.findByApiDigest(digest);
        },
        revision: async () =>
            sha256Digest(
                new TextEncoder().encode(
                    JSON.stringify([await base.revision(), candidates.map(({ digest }) => digest).sort()]),
                ),
            ),
        publish: async () => {
            throw new TypeError("Source preflight overlays cannot publish");
        },
        readAsset: async (digest, id) => {
            const source = candidates.find((source) => source.digest === digest);
            return source
                ? ([...(source.documentationAssets ?? []), ...(source.fixtureAssets ?? [])].find(
                      (asset) => asset.id === id,
                  )?.bytes ?? null)
                : base.readAsset(digest, id);
        },
        async page(input) {
            const rows = new Map<string, AdmittedSourceRelease>();
            let after: string | undefined;
            do {
                const page = await base.page({ sourceId: input.sourceId, after, limit: 100 });
                for (const source of page.items) {
                    rows.set(sourceCoordinate(source), source);
                }
                if (rows.size > 4096) {
                    throw new TypeError("Source preflight inventory exceeds its bound");
                }
                after = page.nextCursor;
            } while (after);
            for (const source of candidates.filter(
                ({ release }) => !input.sourceId || release.sourceId === input.sourceId,
            )) {
                const previous = rows.get(sourceCoordinate(source));
                if (previous && previous.digest !== source.digest) {
                    throw new TypeError("Source preflight immutable coordinate differs");
                }
                rows.set(sourceCoordinate(source), source);
            }
            const ordered = [...rows]
                .filter(([key]) => !input.after || key > input.after)
                .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
            const selected = ordered.slice(0, input.limit);
            return {
                items: selected.map(([, source]) => source),
                ...(ordered.length > selected.length ? { nextCursor: selected.at(-1)![0] } : {}),
            };
        },
    };
    return new SourceApiCatalogue(overlay);
}
