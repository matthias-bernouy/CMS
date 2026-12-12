import { VerifiedArtifactCache } from "@bernouy/ulvia-sources/language/catalogue";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { createHash } from "node:crypto";
import { MongoServerError } from "mongodb";
import type { Db } from "mongodb";
import { verifyStoredSourceReleaseJson } from "@bernouy/ulvia-sources";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { SourceCatalogue } from "../interfaces";
import { assertSourceEvolution, sourceCoordinate } from "../evolution";
import { planSourcePublications } from "../plan";
import { MongoSourceAssets } from "./assets";

type Pin = { key: string; sourceId: string; version: string; digest: string };
type Head = { _id: string; revision: number; pins: Pin[] };
type Artifact = { _id: string; canonicalJson: string; apiDigest: string; sourceId: string; version: string };

/** Revisioned per-source heads expose only fully verified immutable artifacts and blobs. */
export class MongoSourceCatalogue implements SourceCatalogue {
    private readonly verified = new VerifiedArtifactCache<AdmittedSourceRelease>();
    private readonly heads;
    private readonly artifacts;
    private readonly assets;
    constructor(db: Db) {
        this.heads = db.collection<Head>("cms_source_heads");
        this.artifacts = db.collection<Artifact>("cms_source_artifacts");
        this.assets = new MongoSourceAssets(db);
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
        const row = await this.artifacts.findOne({ apiDigest: digest });
        const source = row ? await this.get(row.sourceId, row.version) : null;
        return source && (await sourceExecutionProjection(source)).api.digest === digest ? source : null;
    }
    async init(): Promise<void> {
        await this.artifacts.createIndex({ apiDigest: 1 }, { unique: true });
    }
    async get(sourceId: string, version: string): Promise<AdmittedSourceRelease | null> {
        return this.load(sourceId, version, new Set());
    }
    private async load(
        sourceId: string,
        version: string,
        visiting: Set<string>,
    ): Promise<AdmittedSourceRelease | null> {
        const key = `${sourceId}\0${version}`;
        if (visiting.size >= 24 || visiting.has(key)) {
            throw new TypeError("Cyclic or oversized stored source lineage");
        }
        const head = await this.heads.findOne({ _id: sourceId });
        const pin = head?.pins.find((candidate) => candidate.version === version);
        if (!pin) {
            return null;
        }
        const source = await this.verified.get(pin.digest, async () => {
            const row = await this.artifacts.findOne({ _id: pin.digest });
            if (!row || row.sourceId !== sourceId || row.version !== version) {
                throw new TypeError("Source head disagrees with immutable artifact");
            }
            const next = new Set(visiting).add(key);
            return verifyStoredSourceReleaseJson(row.canonicalJson, pin.digest, {
                get: (id, release) => this.load(id, release, next),
            });
        });
        if (source.release.sourceId !== sourceId || source.release.version !== version) {
            throw new TypeError("Source head coordinate disagrees with verified admission");
        }
        return source;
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
        const items = await Promise.all(
            selected.map(async (pin) => {
                const source = await this.get(pin.sourceId, pin.version);
                if (!source || source.digest !== pin.digest) {
                    throw new TypeError("Source page changed or is corrupt");
                }
                return source;
            }),
        );
        return { items, ...(pins.length > input.limit ? { nextCursor: selected.at(-1)!.key } : {}) };
    }
    async readAsset(digest: string, assetId: string): Promise<Blob | null> {
        const row = await this.artifacts.findOne({ _id: digest });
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
