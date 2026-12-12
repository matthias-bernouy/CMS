import type { AdmittedSourceRelease, SourceReference } from "@bernouy/ulvia-sources";
import { verifySourceReferences } from "@bernouy/ulvia-sources/execution";
import type { SourceCatalogue } from "repository/repository/sources/releases/interfaces";
import type { CollectionPublisher } from "../../CollectionAuthoring";
import { preparationSources } from "./sources";

/** One preparation shares bounded native metadata across parent and requirement resolution. */
export function sourcePreparationEvidence(local: SourceCatalogue, publisher: CollectionPublisher) {
    const remote = preparationSources(publisher);
    const retained = new Map<string, AdmittedSourceRelease>();
    let bytes = 0;
    let status: ReturnType<CollectionPublisher["connectionStatus"]> | undefined;
    const connected = async () => (await (status ??= publisher.connectionStatus())).configured;
    const retain = (source: AdmittedSourceRelease) => {
        const key = `${source.release.sourceId}\0${source.release.version}`;
        const previous = retained.get(key);
        if (previous) {
            if (previous.digest !== source.digest) {
                throw new Error("Conflicting preparation Source coordinate");
            }
            return;
        }
        bytes += new TextEncoder().encode(source.canonicalJson).byteLength;
        if (retained.size >= 64 || bytes > 8 * 1024 * 1024) {
            throw new Error("Preparation exceeds 64 Source releases or 8 MiB including ancestors");
        }
        retained.set(key, source);
    };
    const reader = {
        get: async (id: string, version: string) => {
            const cached = retained.get(`${id}\0${version}`);
            if (cached) {
                return cached;
            }
            const source =
                (await local.get(id, version)) ?? ((await connected()) ? await remote.get(id, version) : null);
            if (source) {
                retain(source);
            }
            return source;
        },
    };
    async function lineage(source: AdmittedSourceRelease, depth = 0): Promise<void> {
        retain(source);
        const pin: SourceReference | undefined = source.release.extends;
        if (!pin) {
            return;
        }
        if (depth >= 23) {
            throw new Error("Preparation Source ancestor depth exceeded");
        }
        const parent =
            (await local.get(pin.sourceId, pin.version)) ?? ((await connected()) ? await remote.pinned(pin) : null);
        if (!parent) {
            throw new Error("Preparation Source parent is unavailable");
        }
        if (parent.digest !== pin.digest) {
            throw new Error("Preparation Source parent digest mismatch");
        }
        await lineage(parent, depth + 1);
    }
    return {
        reader,
        async verify(source: AdmittedSourceRelease) {
            const available = new Map<string, AdmittedSourceRelease>();
            await lineage(source);
            for (const id of new Set(source.release.requires.map((entry) => entry.sourceId))) {
                const page = (await connected()) ? null : await local.page({ sourceId: id, limit: 100 });
                const entries = page?.items ?? (await remote.list(id));
                if (entries.length > 64 || page?.nextCursor) {
                    throw new Error("Preparation requires at most 64 published versions per Source");
                }
                for (const target of entries) {
                    if (target.release.sourceId !== id) {
                        throw new Error("Preparation Source witness identity mismatch");
                    }
                    if (page && local.isAvailable && !(await local.isAvailable(id, target.release.version))) {
                        continue;
                    }
                    available.set(`${id}\0${target.release.version}`, target);
                    await lineage(target);
                }
            }
            await verifySourceReferences(source, [...retained.values()], [...available.values()]);
        },
    };
}
