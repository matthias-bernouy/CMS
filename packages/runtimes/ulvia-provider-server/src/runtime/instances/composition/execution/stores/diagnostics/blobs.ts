import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import type { Db } from "mongodb";
import type { FieldCrypto, EncryptedBlob } from "@bernouy/envelope-crypto";
const partCharacters = 65536;
const maximumEvidenceBytes = 8 * 1024 ** 2;
export const sha = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`;
type BlobPart = { scope: string; owner: string; digest: string; part: number; size: number; payload: EncryptedBlob };
/** Chunked, encrypted and owner-scoped content addressing. No cross-owner deduplication or public URLs. */
export class EvidenceBlobs {
    private readonly rows;
    constructor(
        db: Db,
        private readonly crypto: FieldCrypto,
        private readonly scope: string,
    ) {
        this.rows = db.collection<BlobPart>("agent_diagnostic_blobs");
    }
    async init() {
        await this.rows.createIndex({ scope: 1, owner: 1, digest: 1, part: 1 }, { unique: true });
    }
    async put(owner: string, text: string) {
        const bytes = Buffer.byteLength(text);
        if (bytes > maximumEvidenceBytes) {
            throw new Error("Diagnostic item exceeds its byte bound");
        }
        const digest = sha(text),
            parts = Math.max(1, Math.ceil(text.length / partCharacters));
        for (let part = 0; part < parts; part++) {
            const content = text.slice(part * partCharacters, (part + 1) * partCharacters);
            const raw = JSON.stringify({ binding: [this.scope, owner, digest, part], content });
            const compressed = gzipSync(raw, { level: 3 });
            const payload = await this.crypto.encrypt(compressed.toString("base64"));
            await this.rows.updateOne(
                { scope: this.scope, owner, digest, part },
                { $setOnInsert: { scope: this.scope, owner, digest, part, size: compressed.byteLength, payload } },
                { upsert: true },
            );
        }
        return { digest, byteLength: bytes, parts };
    }
    async read(owner: string, digest: string, part: number) {
        const row = await this.rows.findOne({ scope: this.scope, owner, digest, part }, { maxTimeMS: 5000 });
        if (!row) {
            return null;
        }
        const compressed = Buffer.from(await this.crypto.decrypt(row.payload), "base64");
        const decoded = JSON.parse(gunzipSync(compressed, { maxOutputLength: 1024 ** 2 }).toString("utf8"));
        if (
            JSON.stringify(decoded.binding) !== JSON.stringify([this.scope, owner, digest, part]) ||
            typeof decoded.content !== "string" ||
            decoded.content.length > partCharacters
        ) {
            throw new Error("Diagnostic blob binding mismatch");
        }
        return decoded.content as string;
    }
    async bytes(owner: string) {
        const result = await this.rows
            .aggregate<{ size: number }>(
                [{ $match: { scope: this.scope, owner } }, { $group: { _id: null, size: { $sum: "$size" } } }],
                { maxTimeMS: 5000 },
            )
            .next();
        return result?.size ?? 0;
    }
}
