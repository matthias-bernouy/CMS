import { repositoryUnavailableErrorSchema } from "repository/application/installations/schemas/common/errors";
import { collectionRefusalSchema } from "../collections/refusal";
import { gatewayAuditAppendInvalidinputErrorSchema } from "repository/application/installations/schemas/common/errors";
export const gatewayAuditAppendErrors = {
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
    FORBIDDEN: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
};
export const applyCollectionUpgradeErrors = {
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    INVALID_INPUT: { retryable: false, output: collectionRefusalSchema },
    REVISION_CONFLICT: { retryable: false, output: collectionRefusalSchema },
    RELEASE_MISMATCH: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    BROWSER_CAPABILITIES_APPROVAL_REQUIRED: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    UPGRADE_IN_PROGRESS: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    IDEMPOTENCY_CONFLICT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
};
export const approveProviderConnectionErrors = {
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    FORBIDDEN: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    REVISION_CONFLICT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
export const gatewayDelegationCloseErrors = {
    FORBIDDEN: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
};
export const installCollectionErrors = {
    INVALID_INPUT: { retryable: false, output: collectionRefusalSchema },
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    RELEASE_MISMATCH: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    BROWSER_CAPABILITIES_APPROVAL_REQUIRED: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    INVALID_STATE: { retryable: false, output: collectionRefusalSchema },
    REVISION_CONFLICT: { retryable: true, output: collectionRefusalSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
export const gatewayInvocationIssueErrors = {
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
    FORBIDDEN: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    RATE_LIMITED: { retryable: true, output: gatewayAuditAppendInvalidinputErrorSchema },
};
export const gatewayDispatchPrepareErrors = {
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
    FORBIDDEN: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    RATE_LIMITED: { retryable: true, output: gatewayAuditAppendInvalidinputErrorSchema },
    REVISION_CONFLICT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    INVALID_SELECTION: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
};
export const gatewayIdentityResolveErrors = {
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
    FORBIDDEN: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
};
export const gatewayProviderResolveErrors = {
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    FORBIDDEN: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
export const resumeCollectionUpgradeErrors = {
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    INVALID_INPUT: { retryable: false, output: collectionRefusalSchema },
    REVISION_CONFLICT: { retryable: false, output: collectionRefusalSchema },
    UPGRADE_IN_PROGRESS: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    IDEMPOTENCY_CONFLICT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
};
export const setProviderStatusErrors = {
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    INVALID_STATE: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    REVISION_CONFLICT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
export const updateCollectionConfigurationErrors = {
    INVALID_INPUT: { retryable: false, output: collectionRefusalSchema },
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    REVISION_CONFLICT: { retryable: true, output: collectionRefusalSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
export const capabilitiesDescribeErrors = {
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
export const documentationGetErrors = {
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    REVISION_CONFLICT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
export const documentationSearchErrors = {
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    REVISION_CONFLICT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
export const getCollectionInstallationErrors = {
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
export const getCollectionUpgradeErrors = {
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    REVISION_CONFLICT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
};
export const getContractUpgradeErrors = {
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    REVISION_CONFLICT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    RELEASE_MISMATCH: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    BROWSER_CAPABILITIES_APPROVAL_REQUIRED: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
};
export const gatewayRouteGetErrors = {
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
    FORBIDDEN: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
};
export const getOperationErrors = {
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
export const listAvailableCollectionsErrors = {
    CATALOGUE_TOO_LARGE: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
export const listSiteUsageErrors = {
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    REVISION_CONFLICT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
};
export const repositoryGetErrors = {
    INVALID_INPUT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    NOT_FOUND: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    RELEASE_MISMATCH: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    REVISION_CONFLICT: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CATALOGUE_TOO_LARGE: { retryable: false, output: gatewayAuditAppendInvalidinputErrorSchema },
    CORE_UNAVAILABLE: { retryable: true, output: repositoryUnavailableErrorSchema },
};
