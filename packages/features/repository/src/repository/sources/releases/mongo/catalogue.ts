import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { createHash } from "node:crypto";
import { MongoServerError } from "mongodb";
import type { Db } from "mongodb";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { SourceCatalogue } from "../interfaces";
import { assertSourceEvolution, sourceCoordinate } from "../evolution";
import { planSourcePublications } from "../plan";
import { MongoSourceAssets } from "./assets";

import { MongoSourceMetadata } from "./metadata";
import type { Pin, Head, Artifact } from "./metadata";

/** Revisioned per-source heads expose only fully verified immutable artifacts and blobs. */
export class MongoSourceCatalogue implements SourceCatalogue {
    private readonly metadata;
    private readonly heads;
    private readonly artifacts;
    private readonly assets;
    constructor(db: Db) {
        this.heads = db.collection<Head>("cms_source_heads");
        this.artifacts = db.collection<Artifact>("cms_source_artifacts");
        this.assets = new MongoSourceAssets(db);
        this.metadata = new MongoSourceMetadata(this.heads, this.artifacts);
    }
    async revision() {
        const rows = await this.heads
            .find({}, { projection: { _id: 1, revision: 1 } })
            .sort({ _id: 1 })
            .limit(4097)
            .toArray();
        if (rows.length > 4096) {
            throw new TypeError("Source head inventory exceeds its bound");
        }
        return `sha256:${createHash("sha256").update(JSON.stringify(rows)).digest("hex")}`;
    }
    async findByApiDigest(digest: string) {
        const row = await this.artifacts.findOne({ apiDigest: digest }, { projection: { sourceId: 1, version: 1 } });
        const source = row ? await this.get(row.sourceId, row.version) : null;
        return source && (await sourceExecutionProjection(source)).api.digest === digest ? source : null;
    }
    async init(): Promise<void> {
        await this.artifacts.createIndex({ apiDigest: 1 }, { unique: true });
    }
    get(sourceId: string, version: string) {
        return this.metadata.get(sourceId, version);
    }

    async publish(value: AdmittedSourceRelease) {
        const [source] = await planSourcePublications(this, [value]);
        if (!source) {
            throw new TypeError("Source publication plan is empty");
        }
        const { sourceId, version } = source.release;
        for (let attempt = 0; attempt < 32; attempt++) {
            const head = await this.heads.findOne({ _id: sourceId });
            const existing = head?.pins.find((pin) => pin.version === version);
            if (existing) {
                if (existing.digest !== source.digest) {
                    throw new TypeError("Immutable source coordinate already has different bytes");
                }
                return { added: false, admission: (await this.get(sourceId, version))! };
            }
            if ((head?.pins.length ?? 0) >= 2048) {
                throw new TypeError("Source history exceeds its bound");
            }
            const history = await Promise.all((head?.pins ?? []).map((pin) => this.get(pin.sourceId, pin.version)));
            await assertSourceEvolution(
                history.filter((entry) => entry !== null),
                source,
                this,
            );
            await this.assets.store(source);
            const artifact = {
                canonicalJson: source.canonicalJson,
                apiDigest: (await sourceExecutionProjection(source)).api.digest,
                sourceId,
                version,
            };
            await this.artifacts.updateOne({ _id: source.digest }, { $setOnInsert: artifact }, { upsert: true });
            const stored = await this.artifacts.findOne({ _id: source.digest });
            if (
                !stored ||
                stored.canonicalJson !== source.canonicalJson ||
                stored.sourceId !== sourceId ||
                stored.version !== version
            ) {
                throw new TypeError("Corrupt persisted source artifact");
            }
            const next: Head = {
                _id: sourceId,
                revision: (head?.revision ?? 0) + 1,
                pins: [
                    ...(head?.pins ?? []),
                    { key: sourceCoordinate(source), sourceId, version, digest: source.digest },
                ],
            };
            if (head) {
                const result = await this.heads.replaceOne({ _id: sourceId, revision: head.revision }, next);
                if (!result.matchedCount) {
                    continue;
                }
            } else {
                try {
                    await this.heads.insertOne(next);
                } catch (error) {
                    if (error instanceof MongoServerError && error.code === 11000) {
                        continue;
                    }
                    throw error;
                }
            }
            return { added: true, admission: source };
        }
        throw new TypeError("Source publication contention exceeded its bound");
    }
    async page(input: { sourceId?: string; after?: string; limit: number }) {
        if (
            !Number.isSafeInteger(input.limit) ||
            input.limit < 1 ||
            input.limit > 100 ||
            (input.after !== undefined && (typeof input.after !== "string" || input.after.length > 1024))
        ) {
            throw new TypeError("Invalid source catalogue page");
        }
        const pins = await this.heads
            .aggregate<Pin>([
                ...(input.sourceId ? [{ $match: { _id: input.sourceId } }] : []),
                { $unwind: "$pins" },
                { $replaceWith: "$pins" },
                ...(input.after ? [{ $match: { key: { $gt: input.after } } }] : []),
                { $sort: { key: 1 } },
                { $limit: input.limit + 1 },
            ])
            .toArray();
        const selected = pins.slice(0, input.limit);
        const items = await this.metadata.readPins(selected);
        return { items, ...(pins.length > input.limit ? { nextCursor: selected.at(-1)!.key } : {}) };
    }
    async readAsset(digest: string, assetId: string): Promise<Blob | null> {
        const row = await this.artifacts.findOne({ _id: digest }, { projection: { sourceId: 1, version: 1 } });
        if (!row) {
            return null;
        }
        const source = await this.get(row.sourceId, row.version);
        if (!source || source.digest !== digest) {
            return null;
        }
        const document = source.release.documentation?.find((entry) => `docs/${entry.path}` === assetId);
        if (document) {
            return this.assets.read(digest, assetId, document.byteLength, document.digest);
        }
        // Fixture assets are keyed by the admitted manifest; unknown IDs never reach blob storage.
        const fixture = source.release.fixtureAssets?.find((entry) => entry.id === assetId);
        return fixture ? this.assets.read(digest, assetId, fixture.byteLength, fixture.digest) : null;
    }
}
