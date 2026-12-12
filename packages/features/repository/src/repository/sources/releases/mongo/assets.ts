import { Binary } from "mongodb";
import type { Db } from "mongodb";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { sha256Digest } from "@bernouy/binary-media";

/** Immutable blobs are verified separately and never hydrated by metadata reads. */
export class MongoSourceAssets {
    private readonly rows;
    constructor(db: Db) {
        this.rows = db.collection<{ _id: string; bytes: Binary }>("cms_source_assets");
    }
    async store(source: AdmittedSourceRelease): Promise<void> {
        for (const asset of [...(source.documentationAssets ?? []), ...(source.fixtureAssets ?? [])]) {
            const bytes = new Uint8Array(await asset.bytes.arrayBuffer());
            await this.rows.updateOne(
                { _id: `${source.digest}\0${asset.id}` },
                { $setOnInsert: { bytes: new Binary(bytes) } },
                { upsert: true },
            );
            const stored = await this.read(source.digest, asset.id, bytes.byteLength, await sha256Digest(bytes));
            if (!stored) {
                throw new TypeError("Source asset was not persisted");
            }
        }
    }
    async read(digest: string, id: string, size: number, hash: string): Promise<Blob | null> {
        const row = await this.rows.findOne({ _id: `${digest}\0${id}` });
        if (!row) {
            return null;
        }
        const bytes = new Uint8Array(row.bytes.buffer);
        if (bytes.byteLength !== size || (await sha256Digest(bytes)) !== hash) {
            throw new TypeError("Corrupt source asset");
        }
        return new Blob([bytes]);
    }
}
