import type { SourceDelegationBucket, SourceDelegationEntry, SourceDelegationHeader } from "../../interfaces/documents";
import type { SourceDelegationRecord } from "../../interfaces/delegation";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { parseSourceDelegationRecord, SOURCE_DELEGATION_LIMITS as limits } from "../../core/records";
import { createHash } from "node:crypto";
import { digest, requestId } from "cms-gateway/protocol/source/fields";

export const SOURCE_DELEGATION_BUCKET = "ulvia-source-delegation-bucket/v1";
export const delegationBucketKey = (scope: SourceScope) => `${scope.instanceId}\0${scope.siteId}`;
const integer = (value: unknown, maximum: number) =>
    Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= maximum;
const recordDigest = (value: string) =>
    `sha256:${createHash("sha256").update(`ulvia-source-delegation-record/v1\0${value}`).digest("hex")}`;
export function sourceDelegationEntry(record: SourceDelegationRecord): SourceDelegationEntry {
    const canonicalJson = canonicalizeIJson(record);
    return {
        hash: record.hash,
        requestId: record.requestId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        bytes: Buffer.byteLength(canonicalJson),
        canonicalJson,
        recordDigest: recordDigest(canonicalJson),
        calls: 0,
        usedBytes: 0,
    };
}
export function newDelegationBucket(scope: SourceScope, entry: SourceDelegationEntry): SourceDelegationBucket {
    return {
        _id: delegationBucketKey(scope),
        format: SOURCE_DELEGATION_BUCKET,
        ...scope,
        revision: 1,
        count: 1,
        bytes: entry.bytes,
        expiresAt: new Date(entry.expiresAt),
        entries: [entry],
    };
}
export function readDelegationHeader(scope: SourceScope, value: unknown): SourceDelegationHeader {
    const row = value as SourceDelegationHeader;
    if (
        !row ||
        row._id !== delegationBucketKey(scope) ||
        row.format !== SOURCE_DELEGATION_BUCKET ||
        row.instanceId !== scope.instanceId ||
        row.siteId !== scope.siteId ||
        !integer(row.revision, Number.MAX_SAFE_INTEGER) ||
        row.revision < 1 ||
        !integer(row.count, limits.activeRoots) ||
        !integer(row.bytes, limits.activeRoots * limits.recordBytes) ||
        !(row.expiresAt instanceof Date) ||
        !Number.isFinite(row.expiresAt.getTime()) ||
        row.summary?.valid !== true ||
        !integer(row.summary.liveCount, limits.activeRoots) ||
        !Array.isArray(row.summary.live) ||
        row.summary.live.length > 1 ||
        row.summary.live.some(
            (entry) =>
                !entry ||
                !integer(entry.calls, limits.calls) ||
                !integer(entry.usedBytes, limits.requestBytes) ||
                !integer(entry.bytes, limits.recordBytes) ||
                !integer(entry.createdAt, 8_640_000_000_000_000) ||
                !integer(entry.expiresAt, 8_640_000_000_000_000),
        )
    ) {
        throw new TypeError("Invalid persisted native Source delegation bucket");
    }
    for (const entry of row.summary.live) {
        digest(entry.hash);
        digest(entry.recordDigest);
        requestId(entry.requestId);
    }
    return row;
}
export function readDelegationBody(scope: SourceScope, header: SourceDelegationHeader, hash: string, value: unknown) {
    const row = value as { entries?: Partial<SourceDelegationEntry>[] };
    const metadata = header.summary.live.find((entry) => entry.hash === hash);
    const entry = row?.entries?.[0];
    if (
        !metadata ||
        !Array.isArray(row.entries) ||
        row.entries.length !== 1 ||
        !entry ||
        typeof entry.canonicalJson !== "string" ||
        entry.bytes !== metadata.bytes ||
        entry.recordDigest !== metadata.recordDigest ||
        recordDigest(entry.canonicalJson) !== metadata.recordDigest ||
        Buffer.byteLength(entry.canonicalJson) !== metadata.bytes ||
        entry.hash !== hash ||
        entry.requestId !== metadata.requestId ||
        entry.createdAt !== metadata.createdAt ||
        entry.expiresAt !== metadata.expiresAt
    ) {
        throw new TypeError("Native Source delegation body changed after its metadata preflight");
    }
    const record = parseSourceDelegationRecord(scope, parseStrictJson(entry.canonicalJson, limits.recordBytes, 16));
    if (
        canonicalizeIJson(record) !== entry.canonicalJson ||
        record.hash !== hash ||
        record.requestId !== metadata.requestId ||
        record.createdAt !== metadata.createdAt ||
        record.expiresAt !== metadata.expiresAt
    ) {
        throw new TypeError("Native Source delegation body disagrees with its mandatory header");
    }
    return record;
}
