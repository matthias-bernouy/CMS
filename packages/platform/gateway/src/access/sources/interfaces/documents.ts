import type { SourceScope } from "@bernouy/ulvia-sources/runtime";

export interface SourceDelegationEntry {
    hash: string;
    requestId: string;
    createdAt: number;
    expiresAt: number;
    bytes: number;
    calls: number;
    usedBytes: number;
    canonicalJson: string;
    recordDigest: string;
}
export interface SourceDelegationBucket extends SourceScope {
    _id: string;
    format: "ulvia-source-delegation-bucket/v1";
    revision: number;
    count: number;
    bytes: number;
    expiresAt: Date;
    entries: SourceDelegationEntry[];
}
export interface SourceDelegationHeader extends Omit<SourceDelegationBucket, "entries"> {
    summary: {
        valid: boolean;
        liveCount: number;
        live: Omit<SourceDelegationEntry, "canonicalJson">[];
    };
}
