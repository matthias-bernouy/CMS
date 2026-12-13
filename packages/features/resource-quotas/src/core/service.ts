import { settleRetaining } from "./accounting/retention";
import { consolidate } from "./accounting/consolidation";
import type {
    QuotaOptions,
    QuotaAllocation,
    QuotaPolicy,
    QuotaOwner,
    ReservationRequest,
    ResourceVector,
} from "resource-quotas/interfaces/quotas";
import { parseAllocation, parsePolicy, ownerSchema } from "resource-quotas/schemas/ledger";
import { amounts, QuotaError } from "./values";
import { QuotaTransactions } from "./transactions";
import { prepareReservation, admit } from "./admission";
import { initialLedger, changeAllocation, changePolicy } from "./control";
import { ownedReservation, settle, usage } from "./accounting/settlement";
export class ResourceQuotas {
    private readonly options: QuotaOptions;
    private readonly transactions: QuotaTransactions;
    constructor(options: QuotaOptions) {
        if (typeof options.instanceId !== "string" || !options.instanceId || options.instanceId.length > 200) {
            throw new QuotaError("INVALID_INPUT", "Invalid quota instance scope");
        }
        const authority = options.authority;
        this.options = {
            ...options,
            authority: {
                source: authority.source.bind(authority),
                administration: authority.administration.bind(authority),
                policy: authority.policy.bind(authority),
                usage: authority.usage.bind(authority),
                settlement: authority.settlement.bind(authority),
            },
        };
        this.transactions = new QuotaTransactions(this.options);
    }
    private async owner(owner: QuotaOwner, action: "reserve" | "settle" | "reconcile") {
        ownerSchema.parse(owner);
        if (owner.instanceId !== this.options.instanceId) {
            throw new QuotaError("NOT_FOUND", "Quota scope not found");
        }
        await this.options.authority.source({ ...owner }, action);
    }
    async initialize(allocation: QuotaAllocation, policy: QuotaPolicy): Promise<void> {
        const ledger = initialLedger(this.options, parseAllocation(allocation), parsePolicy(policy));
        await this.options.authority.administration();
        if (!(await this.options.store.insert(ledger))) {
            throw new QuotaError("REVISION_CONFLICT", "Allocation already exists");
        }
    }
    async updateAllocation(allocation: QuotaAllocation, expected: number): Promise<QuotaAllocation> {
        const policy = parseAllocation(allocation);
        await this.options.authority.administration();
        return this.transactions.change(
            () => this.options.authority.administration(),
            (ledger) => changeAllocation(ledger, policy, expected),
        );
    }
    async updatePolicy(policy: QuotaPolicy, expected: number): Promise<QuotaPolicy> {
        policy = parsePolicy(policy);
        await this.options.authority.policy();
        return this.transactions.change(
            () => this.options.authority.policy(),
            (ledger) => changePolicy(ledger, policy, expected),
        );
    }
    async reserve(request: ReservationRequest) {
        const prepared = prepareReservation(request, this.options.now());
        await this.owner(prepared.request.owner, "reserve");
        return this.transactions.change(
            () => this.owner(prepared.request.owner, "reserve"),
            (ledger) => admit(ledger, prepared, this.options.now()),
        );
    }
    async settle(
        owner: QuotaOwner,
        id: string,
        consumed: Partial<ResourceVector>,
        currency?: string,
    ): Promise<boolean> {
        owner = { ...owner };
        const value = amounts(consumed, true);
        await this.owner(owner, "settle");
        return this.transactions.change(
            () => this.owner(owner, "settle"),
            async (ledger) => {
                const entry = ownedReservation(ledger, owner, id);
                if (!entry) {
                    return false;
                }
                await this.options.authority.settlement(structuredClone(entry), { ...value });
                return settle(ledger, owner, id, value, currency);
            },
        );
    }
    async settleRetaining(
        owner: QuotaOwner,
        id: string,
        consumed: Partial<ResourceVector>,
        retained: Partial<ResourceVector>,
        currency?: string,
    ): Promise<boolean> {
        owner = { ...owner };
        const value = amounts(consumed, true),
            keep = amounts(retained);
        await this.owner(owner, "settle");
        return this.transactions.change(
            () => this.owner(owner, "settle"),
            async (ledger) => {
                const entry = ownedReservation(ledger, owner, id);
                if (!entry) {
                    return false;
                }
                await this.options.authority.settlement(structuredClone(entry), { ...value });
                return settleRetaining(ledger, owner, id, value, keep, currency);
            },
        );
    }
    async consolidateRetained(owner: QuotaOwner, ids: readonly string[], target: string): Promise<boolean> {
        owner = { ...owner };
        ids = [...ids];
        if (
            !ids.length ||
            ids.length > 64 ||
            new Set(ids).size !== ids.length ||
            ids.includes(target) ||
            [...ids, target].some((id) => typeof id !== "string" || !id || id.length > 180)
        ) {
            throw new QuotaError("INVALID_INPUT", "Invalid retention consolidation");
        }
        await this.owner(owner, "settle");
        return this.transactions.change(
            () => this.owner(owner, "settle"),
            async (ledger) => {
                for (const id of [...ids, target]) {
                    const entry = ownedReservation(ledger, owner, id);
                    if (entry) {
                        await this.options.authority.settlement(structuredClone(entry), amounts({}));
                    }
                }
                return consolidate(ledger, owner, ids, target);
            },
        );
    }
    async markUnknown(owner: QuotaOwner, id: string): Promise<void> {
        owner = { ...owner };
        await this.owner(owner, "reconcile");
        await this.transactions.change(
            () => this.owner(owner, "reconcile"),
            (ledger) => {
                const entry = ownedReservation(ledger, owner, id);
                if (!entry) {
                    throw new QuotaError("NOT_FOUND", "Reservation not found");
                }
                entry.state = "unknown";
            },
        );
    }
    async usage() {
        await this.options.authority.usage();
        const ledger = await this.transactions.read();
        await this.options.authority.usage();
        return usage(ledger, this.options.now());
    }
}
