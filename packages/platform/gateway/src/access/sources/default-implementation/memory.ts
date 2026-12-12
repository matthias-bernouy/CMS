import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import type {
    SourceDelegationStore,
    SourceDelegationRecord,
    SourceDelegationReference,
} from "../interfaces/delegation";
import {
    parseSourceDelegationRecord,
    sourceDelegationReference,
    delegationTime,
    SOURCE_DELEGATION_LIMITS,
} from "../core/records";
import { requestId } from "cms-gateway/protocol/source/fields";

/** Explicit development/test adapter; one tenant/site owns at most 256 bounded immutable roots. */
export class InMemorySourceDelegationStore implements SourceDelegationStore {
    private readonly rows = new Map<string, { record: SourceDelegationRecord; calls: number; bytes: number }>();
    private readonly scope: SourceScope;
    constructor(scope: SourceScope) {
        assertSourceScope(scope, scope);
        this.scope = Object.freeze({ instanceId: scope.instanceId, siteId: scope.siteId });
    }
    async create(value: SourceDelegationRecord, now: number): Promise<boolean> {
        const record = parseSourceDelegationRecord(this.scope, value);
        delegationTime(now);
        if (record.createdAt > now || record.expiresAt <= now) {
            return false;
        }
        for (const [key, value] of this.rows) {
            if (value.record.expiresAt <= now) {
                this.rows.delete(key);
            }
        }
        if (this.rows.size >= SOURCE_DELEGATION_LIMITS.activeRoots || this.rows.has(record.hash)) {
            return false;
        }
        this.rows.set(record.hash, { record, calls: 0, bytes: 0 });
        return true;
    }
    async get(value: SourceDelegationReference, now: number) {
        const reference = sourceDelegationReference(this.scope, value);
        delegationTime(now);
        const row = this.rows.get(reference.hash);
        return row && row.record.createdAt <= now && row.record.expiresAt > now ? row.record : null;
    }
    async consume(value: SourceDelegationReference, now: number, bytes: number): Promise<boolean> {
        const reference = sourceDelegationReference(this.scope, value);
        delegationTime(now);
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > SOURCE_DELEGATION_LIMITS.requestBytes) {
            return false;
        }
        const row = this.rows.get(reference.hash);
        if (
            !row ||
            row.record.createdAt > now ||
            row.record.expiresAt <= now ||
            row.calls >= SOURCE_DELEGATION_LIMITS.calls ||
            row.bytes + bytes > SOURCE_DELEGATION_LIMITS.requestBytes
        ) {
            return false;
        }
        row.calls++;
        row.bytes += bytes;
        return true;
    }
    async close(value: SourceDelegationReference, id: string): Promise<void> {
        const reference = sourceDelegationReference(this.scope, value);
        requestId(id);
        if (this.rows.get(reference.hash)?.record.requestId === id) {
            this.rows.delete(reference.hash);
        }
    }
}
