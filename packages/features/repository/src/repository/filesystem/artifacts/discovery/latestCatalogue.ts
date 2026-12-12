import { join } from "node:path";
import { deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { LocalRepositoryYanks } from "../../yanks";
import type { CollectionReference } from "./collectionReferences";
import { listDirectories } from "../../core/immutableFiles";
import { collectionReferences, validCollectionScope } from "./collectionReferences";
import type { CollectionReferenceScope } from "./collectionReferences";
import { compareCatalogueKeys } from "../../core/catalogue";

type Channel = "stable" | "beta" | "all";

/** Cached coordinate heads, never release documents or assets. At most six bounded channel views. */
export class LatestCollectionCatalogue {
    private revision = 0;
    private readonly values = new Map<string, readonly CollectionReference[]>();
    private readonly pending = new Map<string, Promise<readonly CollectionReference[]>>();
    constructor(
        private readonly root: string,
        private readonly yanks: Pick<LocalRepositoryYanks, "entries">,
    ) {}

    invalidate() {
        this.revision++;
        this.values.clear();
    }

    async history(input: CollectionReferenceScope): Promise<readonly CollectionReference[]> {
        if (!validCollectionScope(input)) {
            return [];
        }
        const yanked = new Set((await this.yanks.entries("collection")).map((entry) => entry.coordinate));
        return collectionReferences(this.root, input, yanked);
    }

    async read(channel: Channel, refresh = false): Promise<readonly CollectionReference[]> {
        return this.cached(channel, true, refresh);
    }

    async all(channel: Channel, refresh = false): Promise<readonly CollectionReference[]> {
        return this.cached(channel, false, refresh);
    }

    private async cached(channel: Channel, latest: boolean, refresh: boolean): Promise<readonly CollectionReference[]> {
        if (refresh) {
            this.invalidate();
        }
        const key = `${latest ? "latest" : "history"}:${channel}`;
        const current = this.values.get(key);
        if (current) {
            return current;
        }
        const running = this.pending.get(key);
        if (running) {
            return running;
        }
        const load = this.current(channel, latest, key).finally(() => {
            if (this.pending.get(key) === load) {
                this.pending.delete(key);
            }
        });
        this.pending.set(key, load);
        return load;
    }

    private async current(channel: Channel, latest: boolean, key: string): Promise<readonly CollectionReference[]> {
        for (let attempt = 0; attempt < 3; attempt++) {
            const revision = this.revision;
            const entries = await this.build(channel, latest);
            if (this.revision === revision) {
                this.values.set(key, entries);
                return entries;
            }
        }
        throw new Error("Catalogue changed repeatedly during discovery");
    }

    private async build(channel: Channel, latestOnly: boolean): Promise<readonly CollectionReference[]> {
        const entries: CollectionReference[] = [];
        let bytes = 0;
        const releases = join(this.root, "releases");
        const yanked = new Set((await this.yanks.entries("collection")).map((entry) => entry.coordinate));
        for (const publisherId of await listDirectories(releases)) {
            for (const name of await listDirectories(join(releases, publisherId))) {
                const references = await collectionReferences(
                    this.root,
                    { publisherId, collectionId: `${publisherId}/${name}`, channel },
                    yanked,
                );
                const selected = latestOnly ? references.slice(-1) : references;
                for (const reference of selected) {
                    bytes += Buffer.byteLength(JSON.stringify(reference));
                    if (
                        entries.length >= (latestOnly ? 10_000 : 262_144) ||
                        bytes > (latestOnly ? 16 : 64) * 1024 * 1024
                    ) {
                        throw new Error("Collection coordinate index exceeds its bounds");
                    }
                    entries.push(reference);
                }
            }
        }
        entries.sort((a, b) => {
            if (!latestOnly) {
                return compareCatalogueKeys(
                    `${a.publisherId}\0${a.collectionId}\0${a.version}`,
                    `${b.publisherId}\0${b.collectionId}\0${b.version}`,
                );
            }
            const left = `${a.publisherId}\0${a.collectionId}`;
            const right = `${b.publisherId}\0${b.collectionId}`;
            return left < right ? -1 : left > right ? 1 : 0;
        });
        return deepFreeze(entries);
    }
}
