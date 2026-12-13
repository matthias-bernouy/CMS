import type { Db } from "mongodb";
import type { FieldCrypto, EncryptedBlob } from "@bernouy/envelope-crypto";
import { z } from "@bernouy/ulvia-sdk";
import { childId } from "../../agent/state/identity";
const schema = z.strictObject({
    owner: z.string().max(1024),
    runId: z.uuid(),
    steps: z.int().min(0),
    through: z.int().min(0),
});
type Row = { scope: string; owner: string; runId: string; revision: number; due: Date; payload: EncryptedBlob };
/** Durable bounded housekeeping. Minimal idempotency receipts remain after raw evidence expires. */
export async function evidenceExpiry(
    db: Db,
    crypto: FieldCrypto,
    scope: string,
    compact: (owner: string, id: string, runId: string) => Promise<void>,
    retentionMilliseconds = 30 * 86400000,
) {
    if (!Number.isSafeInteger(retentionMilliseconds) || retentionMilliseconds < 0) {
        throw new Error("Invalid evidence retention");
    }
    const rows = db.collection<Row>("agent_evidence_expiry");
    await rows.createIndex({ scope: 1, owner: 1, runId: 1 }, { unique: true });
    await rows.createIndex({ scope: 1, due: 1 });
    const pack = (value: z.infer<typeof schema>, revision: number) =>
        crypto.encrypt(JSON.stringify({ binding: [scope, value.owner, value.runId, revision], value }));
    return {
        async schedule(owner: string, runId: string, steps: number) {
            const value = schema.parse({ owner, runId, steps, through: 0 });
            if (await rows.findOne({ scope, owner, runId }, { projection: { _id: 1 }, maxTimeMS: 5000 })) {
                return;
            }
            try {
                await rows.insertOne({
                    scope,
                    owner,
                    runId,
                    revision: 1,
                    due: new Date(Date.now() + retentionMilliseconds),
                    payload: await pack(value, 1),
                });
            } catch (error) {
                if (!error || typeof error !== "object" || !("code" in error) || error.code !== 11000) {
                    throw error;
                }
            }
        },
        async sweep() {
            const row = await rows.findOne({ scope, due: { $lte: new Date() } }, { sort: { due: 1 }, maxTimeMS: 5000 });
            if (!row) {
                return;
            }
            const decoded = JSON.parse(await crypto.decrypt(row.payload)),
                value = schema.parse(decoded.value);
            if (
                JSON.stringify(decoded.binding) !== JSON.stringify([scope, row.owner, row.runId, row.revision]) ||
                value.owner !== row.owner ||
                value.runId !== row.runId ||
                value.through > value.steps
            ) {
                throw new Error("Evidence expiry binding mismatch");
            }
            const end = Math.min(value.steps, value.through + 4);
            for (let step = value.through + 1; step <= end; step++) {
                for (const kind of ["model", "execution", "review"]) {
                    await compact(value.owner, childId(value.runId, `${kind}:${step}`), value.runId);
                }
            }
            const filter = { scope, owner: row.owner, runId: row.runId, revision: row.revision };
            if (end === value.steps) {
                await rows.deleteOne(filter);
                return;
            }
            const revision = row.revision + 1;
            await rows.updateOne(filter, {
                $set: { revision, payload: await pack({ ...value, through: end }, revision) },
            });
        },
    };
}
