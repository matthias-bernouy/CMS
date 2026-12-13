import type { QuotaStore, QuotaLedger } from "resource-quotas/interfaces/quotas";
import { parseLedger } from "resource-quotas/schemas/ledger";
/** Explicit single-process adapter for tests; production runtimes select a durable adapter. */
export class MemoryQuotaStore implements QuotaStore {
    private readonly ledgers = new Map<string, QuotaLedger>();
    async get(instanceId: string) {
        const value = this.ledgers.get(instanceId);
        return value ? structuredClone(value) : null;
    }
    async insert(ledger: QuotaLedger) {
        const value = parseLedger(ledger);
        if (this.ledgers.has(value.instanceId)) {
            return false;
        }
        this.ledgers.set(value.instanceId, structuredClone(value));
        return true;
    }
    async replace(revision: number, ledger: QuotaLedger) {
        const value = parseLedger(ledger);
        if (this.ledgers.get(value.instanceId)?.revision !== revision) {
            return false;
        }
        this.ledgers.set(value.instanceId, structuredClone(value));
        return true;
    }
}
