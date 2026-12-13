export { ResourceQuotas } from "resource-quotas/core/service";
export { prepareReservation } from "resource-quotas/core/admission";
export { QuotaError } from "resource-quotas/core/values";
export { resourceNames, periodResources } from "resource-quotas/core/resources";
export type {
    ResourceName,
    ResourceVector,
    ResourceLimits,
    QuotaOwner,
    QuotaAllocation,
    QuotaPolicy,
    QuotaReservation,
    QuotaLedger,
    ReservationRequest,
    QuotaStore,
    QuotaAuthority,
    QuotaOptions,
} from "resource-quotas/interfaces/quotas";
