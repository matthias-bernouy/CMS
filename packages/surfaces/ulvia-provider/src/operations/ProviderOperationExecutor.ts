import { randomUUIDv7 } from "bun";
import { ProviderCapabilityDispatchError, type ProviderCapabilityInvocationContext } from "../dispatch/registry";
import type { ProviderOperationHandler, ProviderOperationRecord, ProviderOperationStore } from "./types";
import { reportFailure, runProviderOperation, type ProviderOperationFailureObservation } from "./execution";
import type { CapabilityErrorDefinition, ResolvedContract } from "@bernouy/ulvia-sources/language";
import { validatedOperationHandler } from "./handler";

export type { ProviderOperationFailureObservation } from "./execution";

const DEFAULT_LEASE_MS = 30_000;
const DEFAULT_RECOVERY_LIMIT = 100;

export type ProviderOperationExecutorOptions = Readonly<{
    contracts?: readonly ResolvedContract[];
    leaseMs?: number;
    recoveryLimit?: number;
    retainResource?: () => () => void;
    onFailure?: (observation: ProviderOperationFailureObservation, error?: unknown) => void;
}>;

export class ProviderOperationExecutor {
    readonly #handlers = new Map<string, ProviderOperationHandler>();
    readonly #sourceHandlers = new Map<string, ProviderOperationHandler>();
    readonly #errors = new Map<string, readonly CapabilityErrorDefinition[]>();
    readonly #running = new Map<string, Promise<void>>();
    #stopping = false;

    constructor(
        readonly store: ProviderOperationStore,
        private readonly now: () => Date = () => new Date(),
        private readonly options: ProviderOperationExecutorOptions = {},
    ) {
        for (const contract of options.contracts ?? []) {
            for (const capability of contract.capabilities) {
                this.#errors.set(
                    `${operationKey(contract.release.contractId, capability.definition.id)}\0${contract.release.version}`,
                    capability.definition.errors,
                );
            }
        }
        if (this.leaseMs < 3) {
            throw new TypeError("Provider operation lease duration must be at least 3 milliseconds.");
        }
    }

    private get leaseMs(): number {
        return this.options.leaseMs ?? DEFAULT_LEASE_MS;
    }

    register(
        contractId: string,
        capabilityId: string,
        handler: ProviderOperationHandler,
        errors:
            | readonly CapabilityErrorDefinition[]
            | ((version: string) => readonly CapabilityErrorDefinition[] | undefined) = [],
    ): void {
        const key = operationKey(contractId, capabilityId);
        if (this.#handlers.has(key)) {
            throw new Error(`Provider operation is already registered: ${contractId}/${capabilityId}`);
        }
        this.#handlers.set(
            key,
            validatedOperationHandler(
                handler,
                typeof errors === "function"
                    ? errors
                    : this.options.contracts
                      ? (version) => this.#errors.get(`${key}\0${version}`)
                      : errors,
                { contractId, capabilityId },
            ),
        );
    }

    async enqueue(
        contractId: string,
        capabilityId: string,
        input: Readonly<Record<string, unknown>>,
        context: ProviderCapabilityInvocationContext,
    ): Promise<{ operationId: string }> {
        if (this.#stopping) {
            throw new ProviderCapabilityDispatchError("PROVIDER_SHUTTING_DOWN", 503);
        }
        if (!context.idempotencyKey) {
            throw new ProviderCapabilityDispatchError("IDEMPOTENCY_KEY_REQUIRED", 422);
        }
        if (context.sourceInvocation && context.invocation?.contractId !== contractId) {
            throw new TypeError("Native operation crossed its authenticated Source API");
        }
        const now = this.now().toISOString();
        const candidate: ProviderOperationRecord = {
            id: randomUUIDv7(),
            siteId: context.siteId,
            contractId,
            capabilityId,
            idempotencyKey: context.idempotencyKey,
            inputDigest: operationDigest(input, context),
            input: structuredClone(input),
            context: snapshotOperationContext(context),
            status: "queued",
            revision: 1,
            createdAt: now,
            updatedAt: now,
        };
        // Validate native provenance before any receipt lookup or durable business-state mutation.
        const principal = operationPrincipal(candidate.context, capabilityId);
        const stored = await this.store.createOrGet(candidate);
        if (
            stored.record.inputDigest !== candidate.inputDigest ||
            operationPrincipal(stored.record.context, capabilityId) !== principal
        ) {
            throw new ProviderCapabilityDispatchError("IDEMPOTENCY_CONFLICT", 409);
        }
        void this.#execute(stored.record).catch(() => undefined);
        return { operationId: stored.record.id };
    }

    registerSource(
        sourceId: string,
        capabilityId: string,
        handler: ProviderOperationHandler,
        errors: (version: string) => readonly CapabilityErrorDefinition[] | undefined,
    ): void {
        const key = operationKey(sourceId, capabilityId);
        if (this.#sourceHandlers.has(key)) {
            throw new Error(`Source operation is already registered: ${sourceId}/${capabilityId}`);
        }
        this.#sourceHandlers.set(
            key,
            validatedOperationHandler(handler, errors, { contractId: sourceId, capabilityId }),
        );
    }

    async recover(limit = this.options.recoveryLimit ?? DEFAULT_RECOVERY_LIMIT): Promise<number> {
        if (this.#stopping) {
            return 0;
        }
        const records = await this.store.listRecoverable(this.now().toISOString(), limit);
        if (this.#stopping) {
            return 0;
        }
        await Promise.all(records.map((record) => this.#execute(record)));
        return records.length;
    }

    async stop(): Promise<void> {
        this.#stopping = true;
        while (this.#running.size > 0) {
            await Promise.allSettled([...this.#running.values()]);
        }
    }

    #execute(record: ProviderOperationRecord): Promise<void> {
        const active = this.#running.get(record.id);
        if (active) {
            return active;
        }
        if (this.#stopping || record.status === "succeeded" || record.status === "failed") {
            return Promise.resolve();
        }
        const running = this.#executeRetained(record)
            .catch((error) => {
                reportFailure(this.options, record, "executor-failed", "OPERATION_EXECUTOR_FAILED", 0, error);
                throw error;
            })
            .finally(() => {
                if (this.#running.get(record.id) === running) {
                    this.#running.delete(record.id);
                }
            });
        this.#running.set(record.id, running);
        return running;
    }

    async #executeRetained(record: ProviderOperationRecord): Promise<void> {
        const release = this.options.retainResource?.();
        try {
            await runProviderOperation(
                this.store,
                record,
                (record.context.sourceInvocation ? this.#sourceHandlers : this.#handlers).get(
                    operationKey(record.contractId, record.capabilityId),
                ),
                { leaseMs: this.leaseMs, now: this.now, onFailure: this.options.onFailure },
            );
        } finally {
            release?.();
        }
    }
}

function operationKey(contractId: string, capabilityId: string): string {
    return `${contractId}\0${capabilityId}`;
}

import { operationDigest, snapshotOperationContext, operationPrincipal } from "./context";
