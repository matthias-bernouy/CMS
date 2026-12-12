import { VerifiedArtifactCache } from "@bernouy/ulvia-sources/language/catalogue";
import { verifyStoredSourceReleaseJson } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { Collection } from "mongodb";
import { createHash } from "node:crypto";

type MetadataRead = { visiting: Set<string>; cache: Map<string, AdmittedSourceRelease>; bytes: number };
export type Pin = { key: string; sourceId: string; version: string; digest: string };
export type Head = { _id: string; revision: number; pins: Pin[] };
export type Artifact = { _id: string; canonicalJson: string; apiDigest: string; sourceId: string; version: string };

/** Request-local admissions account for every ancestor; shared caching retains only bounded bytes. */
export class MongoSourceMetadata {
    private readonly immutable = new VerifiedArtifactCache<Pick<Artifact, "canonicalJson" | "sourceId" | "version">>();
    constructor(
        private readonly heads: Collection<Head>,
        private readonly artifacts: Collection<Artifact>,
    ) {}
    async get(sourceId: string, version: string): Promise<AdmittedSourceRelease | null> {
        return this.load(sourceId, version, { visiting: new Set(), cache: new Map(), bytes: 0 });
    }
    private async load(sourceId: string, version: string, state: MetadataRead): Promise<AdmittedSourceRelease | null> {
        const key = `${sourceId}\0${version}`;
        const { visiting, cache } = state;
        if (cache.has(key)) {
            return cache.get(key)!;
        }
        if (visiting.size >= 24 || visiting.has(key)) {
            throw new TypeError("Cyclic or oversized stored source lineage");
        }
        const head = await this.heads.findOne({ _id: sourceId });
        const pin = head?.pins.find((candidate) => candidate.version === version);
        if (!pin) {
            return null;
        }
        const row = await this.immutable.get(pin.digest, async () => {
            const row = await this.artifacts.findOne(
                { _id: pin.digest },
                { projection: { canonicalJson: 1, sourceId: 1, version: 1 } },
            );
            if (
                !row ||
                row.sourceId !== sourceId ||
                row.version !== version ||
                Buffer.byteLength(row.canonicalJson) > 8 * 1024 * 1024 ||
                `sha256:${createHash("sha256").update(row.canonicalJson).digest("hex")}` !== pin.digest
            ) {
                throw new TypeError("Corrupt immutable Source metadata");
            }
            return row;
        });
        if (row.sourceId !== sourceId || row.version !== version) {
            throw new TypeError("Source head disagrees with immutable artifact");
        }
        state.bytes += Buffer.byteLength(row.canonicalJson);
        if (state.bytes > 32 * 1024 * 1024) {
            throw new TypeError("Source metadata read exceeds its 32 MiB budget including ancestors");
        }
        visiting.add(key);
        const source = await verifyStoredSourceReleaseJson(row.canonicalJson, pin.digest, {
            get: (id, release) => this.load(id, release, state),
        });
        visiting.delete(key);
        cache.set(key, source);
        if (source.release.sourceId !== sourceId || source.release.version !== version) {
            throw new TypeError("Source head coordinate disagrees with verified admission");
        }
        return source;
    }

    async readPins(pins: readonly Pin[]) {
        const state: MetadataRead = { visiting: new Set(), cache: new Map(), bytes: 0 };
        const items = [];
        for (const pin of pins) {
            const source = await this.load(pin.sourceId, pin.version, state);
            if (!source || source.digest !== pin.digest) {
                throw new TypeError("Source page changed or is corrupt");
            }
            items.push(source);
        }
        return items;
    }
}
