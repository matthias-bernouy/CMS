import { executionOwnerKey } from "../access/sources";
import { selectedAgentRoute } from "../agent/state/contracts";
import { ResourceQuotas, periodResources, prepareReservation } from "@bernouy/resource-quotas";
import type { QuotaOwner, ResourceVector, ResourceName } from "@bernouy/resource-quotas";
import { MongoQuotaStore } from "@bernouy/resource-quotas/mongo";
import type { Db } from "mongodb";
import type { ExecutionGateway } from "../access/sources";
export type BudgetTicket = { owner: QuotaOwner; id: string; reserved?: true };
/** Missing operator allocation refuses admission. Expiry never releases physical or unknown resources. */
export class ExecutionBudgets {
    readonly quotas: ResourceQuotas;
    private readonly proofs = new Set<string>();
    constructor(
        db: Db,
        private readonly gateway: ExecutionGateway,
        private readonly instanceId: string,
        private readonly providerId: string,
    ) {
        this.quotas = new ResourceQuotas({
            instanceId,
            store: new MongoQuotaStore(db),
            now: Date.now,
            authority: {
                source: async (owner, action) => {
                    if (owner.instanceId !== instanceId) {
                        throw new Error("Foreign quota owner");
                    }
                    if (action === "reserve") {
                        const installed = await gateway.installations.get({
                            siteId: gateway.siteId,
                            installationId: owner.installationId,
                        });
                        if (installed?.installation.status !== "enabled") {
                            throw new Error("Quota source is not enabled");
                        }
                    }
                },
                administration: async () => {
                    throw new Error("Cluster administration is required");
                },
                policy: async () => {
                    throw new Error("Instance policy administration is required");
                },
                usage: async () => {},
                settlement: async (reservation) => {
                    if (!this.proofs.has(this.key(reservation.owner, reservation.id))) {
                        throw new Error("Trusted physical-stop or metering evidence is required");
                    }
                },
            },
        });
    }
    private key(owner: QuotaOwner, id: string) {
        return JSON.stringify([owner.instanceId, owner.installationId, id]);
    }
    private owner(source: string): QuotaOwner {
        const tuple = JSON.parse(source);
        if (
            !Array.isArray(tuple) ||
            tuple.length !== 3 ||
            tuple[0] !== this.instanceId ||
            tuple[1] !== this.gateway.siteId ||
            typeof tuple[2] !== "string"
        ) {
            throw new Error("Invalid resource owner scope");
        }
        return { instanceId: this.instanceId, installationId: tuple[2] };
    }
    async source() {
        const route = await selectedAgentRoute(this.gateway, this.instanceId, this.providerId);
        if (
            !route ||
            route.installation.installation.accountId !== this.instanceId ||
            !(await this.gateway.routes.isCurrent(route))
        ) {
            throw new Error("Agent allocation owner unavailable");
        }
        return JSON.stringify([
            this.instanceId,
            this.gateway.siteId,
            executionOwnerKey(route.source.release.sourceId, route.selection.installationId),
        ]);
    }
    async hold(
        source: string,
        id: string,
        amounts: Partial<ResourceVector>,
        deadline = 253402214400000,
    ): Promise<BudgetTicket> {
        const owner = this.owner(source);
        const usage = await this.quotas.usage();
        if (!usage.allocation.enabled || !usage.policy.enabled) {
            throw new Error("Resource admission is disabled");
        }
        // Metadata with explicitly disabled storage ceilings needs no growing ledger ticket.
        // Metered requests retain their ticket so settlement still records actual usage.
        if (
            Object.entries(amounts).length &&
            Object.entries(amounts).every(
                ([name, amount]) =>
                    !periodResources.has(name) &&
                    Number.isSafeInteger(amount) &&
                    amount >= 0 &&
                    usage.effectiveLimits[name as ResourceName] === null,
            )
        ) {
            prepareReservation({ owner, id, jobId: id, epoch: 1, deadline, amounts }, Date.now());
            const installed = await this.gateway.installations.get({
                siteId: this.gateway.siteId,
                installationId: owner.installationId,
            });
            if (installed?.installation.status !== "enabled") {
                throw new Error("Quota source is not enabled");
            }
            return { owner, id };
        }
        await this.quotas.reserve({ owner, id, jobId: id, epoch: 1, deadline, amounts });
        return { owner, id, reserved: true };
    }
    async requireUnbounded(resource: ResourceName) {
        await this.source();
        const usage = await this.quotas.usage();
        if (!usage.allocation.enabled || !usage.policy.enabled || usage.effectiveLimits[resource] !== null) {
            throw new Error("Unbounded storage requires explicit host and instance authorization");
        }
    }
    async settled(ticket: BudgetTicket, actual: Partial<ResourceVector> = {}, retained: Partial<ResourceVector> = {}) {
        const key = this.key(ticket.owner, ticket.id);
        this.proofs.add(key);
        try {
            await this.quotas.settleRetaining(ticket.owner, ticket.id, actual, retained);
        } finally {
            this.proofs.delete(key);
        }
    }
    async unknown(ticket: BudgetTicket) {
        await this.quotas.markUnknown(ticket.owner, ticket.id);
    }
    async stopped(source: string, id: string) {
        await this.settled({ owner: this.owner(source), id });
    }
    async compacted(source: string, ids: readonly string[], target: string) {
        const owner = this.owner(source),
            keys = [...ids, target].map((id) => this.key(owner, id));
        keys.forEach((key) => this.proofs.add(key));
        try {
            await this.quotas.consolidateRetained(owner, ids, target);
        } finally {
            keys.forEach((key) => this.proofs.delete(key));
        }
    }
    async retainReceipt(source: string, id: string, retained: Partial<ResourceVector>) {
        await this.settled({ owner: this.owner(source), id }, {}, retained);
    }
}
