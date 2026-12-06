import { authoringFeature } from "@bernouy/repository/features/authoring";
import type { ProviderOperationRecord } from "@bernouy/ulvia-provider";
export const uuid = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
export function publication(number: number, patch: Partial<ProviderOperationRecord> = {}): ProviderOperationRecord {
    return {
        id: uuid(number),
        siteId: "default",
        contractId: "ulvia/cms.authoring",
        capabilityId: "publish-collection-operation",
        context: {
            siteId: "default",
            providerId: "ulvia/primary-provider",
            subjectId: "admin",
            requestId: uuid(1000 + number),
            contractVersion: authoringFeature.version,
        },
        input: {
            preparationId: uuid(2000 + number),
            expectedDigest: `sha256:${"a".repeat(64)}`,
            privateSource: "private source must not appear",
        },
        inputDigest: `sha256:${"b".repeat(64)}`,
        idempotencyKey: `publication-${number}`,
        status: "failed",
        revision: 1,
        createdAt: "2026-12-06T00:00:00Z",
        updatedAt: "2026-12-06T00:01:00Z",
        errorCode: "CORE_UNAVAILABLE",
        errorOutput: {
            message: "publication requires reconciliation",
            publicationState: "unknown",
            privateDiagnostic: "must not appear in list",
        },
        ...patch,
    };
}
