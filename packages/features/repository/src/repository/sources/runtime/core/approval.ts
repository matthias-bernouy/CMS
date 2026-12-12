import type { SourceApprovalCommand } from "../interfaces/installations";
import type { SourceSelectionCatalogue, SourceInstallation } from "@bernouy/ulvia-sources/runtime";
import {
    parseSourceInstallation,
    parseSourceRuntimeReport,
    validateSourceInstallation,
    validateSourceRuntimeReport,
} from "@bernouy/ulvia-sources/runtime";
import { captured, object, timestamp } from "./state";

export function captureSourceApproval(value: SourceApprovalCommand) {
    const input = object(captured(value), ["candidate", "report", "preparedAt", "approvedBy"]);
    const candidate = object(input.candidate, [
        "id",
        "instanceId",
        "siteId",
        "authorityId",
        "accountId",
        "runtimeInstanceId",
        "endpoint",
        "source",
        "credentialRef",
        "gatewayCredentialRef",
        "configuration",
    ]);
    const { source, ...fields } = candidate;
    const preparedAt = timestamp(input.preparedAt);
    const installation = parseSourceInstallation({
        ...fields,
        format: "ulvia-source-installation/v1",
        status: "enabled",
        approval: { source, approvedAt: preparedAt, approvedBy: input.approvedBy },
        createdAt: preparedAt,
        updatedAt: preparedAt,
    });
    return { installation, report: parseSourceRuntimeReport(input.report), preparedAt };
}

export async function prepareSourceApproval(
    command: ReturnType<typeof captureSourceApproval>,
    catalogue: SourceSelectionCatalogue,
    clock: () => string,
    previous?: SourceInstallation,
) {
    const pin = command.installation.approval.source;
    const source = await catalogue.get(pin.sourceId, pin.version);
    if (!source || (await catalogue.isSelectable(pin.sourceId, pin.version)) !== true) {
        throw new Error("SOURCE_APPROVAL_RELEASE_UNAVAILABLE");
    }
    const now = timestamp(clock());
    const age = Date.parse(now) - Date.parse(command.preparedAt);
    if (
        age < 0 ||
        age > 5 * 60 * 1000 ||
        Date.parse(command.preparedAt) < Date.parse(timestamp(source.release.publishedAt))
    ) {
        throw new Error("SOURCE_PREPARATION_IS_STALE");
    }
    const installation = validateSourceInstallation(
        {
            ...command.installation,
            status: previous?.status ?? "enabled",
            createdAt: previous?.createdAt ?? now,
            updatedAt: now,
            approval: { ...command.installation.approval, approvedAt: now },
        },
        source,
    );
    const report = validateSourceRuntimeReport(command.report, installation, source);
    return { installation, observation: { observedAt: now, report } };
}
