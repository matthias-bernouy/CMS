import type { QuotaOptions, QuotaLedger } from "resource-quotas/interfaces/quotas";
import { parseLedger } from "resource-quotas/schemas/ledger";
import { add, QuotaError } from "./values";
export class QuotaTransactions {
    constructor(private readonly options: QuotaOptions) {}
    async read(): Promise<QuotaLedger> {
        const current = await this.options.store.get(this.options.instanceId);
        if (!current) {
            throw new QuotaError("NOT_FOUND", "Allocation is not provisioned");
        }
        const ledger = parseLedger(current);
        if (ledger.instanceId !== this.options.instanceId) {
            throw new Error("Quota store returned another instance");
        }
        return ledger;
    }
    async change<T>(authorize: () => Promise<void>, mutate: (ledger: QuotaLedger) => T | Promise<T>): Promise<T> {
        for (let attempt = 0; attempt < 8; attempt++) {
            const ledger = await this.read();
            const revision = ledger.revision;
            const result = await mutate(ledger);
            ledger.revision = add(revision, 1);
            if (new TextEncoder().encode(JSON.stringify(ledger)).byteLength > 2 * 1024 * 1024) {
                throw new QuotaError("QUOTA_EXCEEDED", "Quota ledger capacity exceeded");
            }
            parseLedger(ledger);
            await authorize();
            if (await this.options.store.replace(revision, ledger)) {
                return result;
            }
        }
        throw new QuotaError("BUSY", "Quota contention exceeded its bounded retry budget");
    }
}
