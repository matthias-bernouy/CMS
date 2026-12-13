import type { Collection, Db } from "mongodb";
import type { QuotaStore, QuotaLedger } from "resource-quotas/interfaces/quotas";
import { parseLedger } from "resource-quotas/schemas/ledger";
type Row = QuotaLedger & { _id: string };
export class MongoQuotaStore implements QuotaStore {
    private readonly rows: Collection<Row>;
    constructor(database: Db) {
        this.rows = database.collection<Row>("resource_quota_ledgers_v1");
    }
    async get(instanceId: string) {
        const row = await this.rows.findOne({ _id: instanceId }, { maxTimeMS: 5000 });
        if (!row) {
            return null;
        }
        const { _id, ...value } = row;
        if (_id !== value.instanceId) {
            throw new Error("Quota ledger identity mismatch");
        }
        return parseLedger(value);
    }
    async insert(ledger: QuotaLedger) {
        const value = parseLedger(ledger);
        try {
            await this.rows.insertOne({ ...value, _id: value.instanceId });
            return true;
        } catch (error) {
            if (error && typeof error === "object" && "code" in error && error.code === 11000) {
                return false;
            }
            throw error;
        }
    }
    async replace(revision: number, ledger: QuotaLedger) {
        const value = parseLedger(ledger);
        const result = await this.rows.replaceOne({ _id: value.instanceId, revision }, value);
        return result.matchedCount === 1;
    }
}
