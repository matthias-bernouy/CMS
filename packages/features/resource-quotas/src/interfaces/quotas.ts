import type { resourceNames } from "resource-quotas/core/resources";
export type ResourceName = (typeof resourceNames)[number];
export type ResourceVector = Record<ResourceName, number>;
export type ResourceLimits = Record<ResourceName, number | null>;
export type QuotaOwner = { instanceId: string; installationId: string };
export type QuotaAllocation = {
    revision: number;
    enabled: boolean;
    limits: ResourceLimits;
    currency: string;
    maxReservations: number;
    retainedPeriods: number;
    period: "utc-calendar-month";
};
export type QuotaPolicy = { revision: number; enabled: boolean; limits: ResourceLimits };
export type QuotaReservation = {
    id: string;
    owner: QuotaOwner;
    jobId: string;
    epoch: number;
    deadline: number;
    period: string;
    amounts: ResourceVector;
    requestDigest: string;
    currency: string | null;
    allocationRevision: number;
    policyRevision: number;
    state: "reserved" | "unknown";
};
export type QuotaPeriod = { key: string; used: ResourceVector };
export type QuotaLedger = {
    format: "resource-ledger/v1";
    instanceId: string;
    revision: number;
    allocation: QuotaAllocation;
    policy: QuotaPolicy;
    periods: QuotaPeriod[];
    reservations: QuotaReservation[];
    lastPeriod: string;
};
export type ReservationRequest = {
    id: string;
    owner: QuotaOwner;
    jobId: string;
    epoch: number;
    deadline: number;
    amounts: Partial<ResourceVector>;
    currency?: string;
};
export interface QuotaStore {
    get(instanceId: string): Promise<QuotaLedger | null>;
    insert(ledger: QuotaLedger): Promise<boolean>;
    replace(expectedRevision: number, ledger: QuotaLedger): Promise<boolean>;
}
export interface QuotaAuthority {
    source(owner: QuotaOwner, action: "reserve" | "settle" | "reconcile"): Promise<void>;
    administration(): Promise<void>;
    policy(): Promise<void>;
    settlement(reservation: QuotaReservation, consumed: ResourceVector): Promise<void>;
    usage(): Promise<void>;
}
export type QuotaOptions = { instanceId: string; store: QuotaStore; authority: QuotaAuthority; now: () => number };
