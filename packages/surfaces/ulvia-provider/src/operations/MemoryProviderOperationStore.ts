import type {
    ProviderOperationPage,
    ProviderPublicationActor,
    ProviderPublicationOperationPage,
    ProviderOperationRecord,
    ProviderOperationStore,
    ProviderOperationSummary,
} from "./types";

export class MemoryProviderOperationStore implements ProviderOperationStore {
    readonly #records = new Map<string, ProviderOperationRecord>();

    async latest(siteId: string, contractId: string, capabilityId: string): Promise<ProviderOperationSummary | null> {
        const record = [...this.#records.values()]
            .filter(
                (item) =>
                    item.siteId === siteId && item.contractId === contractId && item.capabilityId === capabilityId,
            )
            .sort((a, b) => (a.id > b.id ? -1 : 1))[0];
        if (!record) {
            return null;
        }
        const {
            input: _input,
            context: _context,
            idempotencyKey: _key,
            inputDigest: _digest,
            result: _result,
            lease: _lease,
            ...summary
        } = record;
        return structuredClone(summary);
    }

    async createOrGet(
        candidate: ProviderOperationRecord,
    ): Promise<{ record: ProviderOperationRecord; created: boolean }> {
        const existing = [...this.#records.values()].find(
            (record) =>
                record.siteId === candidate.siteId &&
                record.contractId === candidate.contractId &&
                record.context.contractVersion === candidate.context.contractVersion &&
                record.capabilityId === candidate.capabilityId &&
                record.idempotencyKey === candidate.idempotencyKey,
        );
        if (existing) {
            return { record: clone(existing), created: false };
        }
        this.#records.set(candidate.id, clone(candidate));
        return { record: clone(candidate), created: true };
    }

    async get(siteId: string, id: string): Promise<ProviderOperationRecord | null> {
        const record = this.#records.get(id);
        return record?.siteId === siteId ? clone(record) : null;
    }

    async list(
        siteId: string,
        contractId: string,
        cursor: string | undefined,
        limit: number,
    ): Promise<ProviderOperationPage> {
        const records = [...this.#records.values()]
            .filter(
                (record) =>
                    record.siteId === siteId && record.contractId === contractId && (!cursor || record.id < cursor),
            )
            .sort((left, right) => right.id.localeCompare(left.id))
            .slice(0, limit + 1);
        const hasMore = records.length > limit;
        const items = records.slice(0, limit).map(clone);
        return { items, ...(hasMore ? { nextCursor: items.at(-1)!.id } : {}) };
    }

    async listPublications(
        siteId: string,
        actor: ProviderPublicationActor,
        cursor: string | undefined,
        limit: number,
    ): Promise<ProviderPublicationOperationPage> {
        const records = [...this.#records.values()]
            .filter(
                (record) =>
                    record.siteId === siteId &&
                    record.contractId === "ulvia/cms.authoring" &&
                    record.capabilityId === "publish-collection-operation" &&
                    record.context.providerId === actor.providerId &&
                    record.context.subjectId === actor.subjectId &&
                    (!cursor || record.id < cursor),
            )
            .sort((left, right) => right.id.localeCompare(left.id))
            .slice(0, limit + 1);
        const items = records.slice(0, limit).map((record) => {
            if (typeof record.input.preparationId !== "string" || typeof record.input.expectedDigest !== "string") {
                throw new Error("Invalid persisted publication references");
            }
            return {
                operationId: record.id,
                preparationId: record.input.preparationId,
                expectedDigest: record.input.expectedDigest,
                status: record.status,
                createdAt: record.createdAt,
                updatedAt: record.updatedAt,
                ...(record.errorCode ? { errorCode: record.errorCode } : {}),
            };
        });
        return { items, ...(records.length > limit ? { nextCursor: items.at(-1)!.operationId } : {}) };
    }

    async listRecoverable(now: string, limit: number): Promise<readonly ProviderOperationRecord[]> {
        return [...this.#records.values()]
            .filter(
                (record) =>
                    record.status === "queued" || (record.status === "running" && record.lease!.expiresAt <= now),
            )
            .sort((left, right) => left.id.localeCompare(right.id))
            .slice(0, limit)
            .map(clone);
    }

    async claim(id: string, revision: number, token: string, expiresAt: string, now: string): Promise<boolean> {
        const record = this.#records.get(id);
        if (
            !record ||
            record.revision !== revision ||
            (record.status !== "queued" && !(record.status === "running" && record.lease!.expiresAt <= now))
        ) {
            return false;
        }
        this.#records.set(id, {
            ...record,
            status: "running",
            revision: revision + 1,
            updatedAt: now,
            lease: { token, expiresAt },
        });
        return true;
    }

    renew(id: string, token: string, expiresAt: string, now: string): Promise<boolean> {
        return this.#ownedUpdate(id, token, (record) => ({ ...record, updatedAt: now, lease: { token, expiresAt } }));
    }

    succeed(id: string, token: string, result: unknown, now: string): Promise<boolean> {
        return this.#ownedUpdate(id, token, (record) => ({
            ...record,
            status: "succeeded",
            revision: record.revision + 1,
            updatedAt: now,
            result: structuredClone(result),
            lease: undefined,
        }));
    }

    fail(
        id: string,
        token: string,
        errorCode: string,
        now: string,
        errorOutput?: unknown,
        errorContentLanguage?: string,
    ): Promise<boolean> {
        return this.#ownedUpdate(id, token, (record) => ({
            ...record,
            status: "failed",
            revision: record.revision + 1,
            updatedAt: now,
            errorCode,
            ...(errorOutput === undefined ? {} : { errorOutput: structuredClone(errorOutput) }),
            ...(errorContentLanguage ? { errorContentLanguage } : {}),
            lease: undefined,
        }));
    }

    async #ownedUpdate(
        id: string,
        token: string,
        update: (record: ProviderOperationRecord) => ProviderOperationRecord,
    ): Promise<boolean> {
        const record = this.#records.get(id);
        if (record?.status !== "running" || record.lease?.token !== token) {
            return false;
        }
        this.#records.set(id, update(record));
        return true;
    }
}

function clone(record: ProviderOperationRecord): ProviderOperationRecord {
    return structuredClone(record);
}
