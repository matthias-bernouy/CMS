import type { SourceInstallation, SourceScope, SourceInstallationReference } from "../interfaces/SourceState";
import type { AdmittedSourceRelease } from "ulvia-sources/interfaces/SourceAdmission";
import { assertSourceAdmission } from "ulvia-sources/core/admission/registry";
import { isResourceId, deepFreeze } from "ulvia-sources/language/exports/protocol";
import { validateSchemaValue } from "ulvia-sources/language/exports/language/schema";
import { snapshot, record, text, identifier, dateTime, credentialReference, origin, sourceReference } from "./fields";

/** Strict current storage reader: predecessor conversion belongs to explicit maintenance. */
export function parseSourceInstallation(value: unknown): SourceInstallation {
    const input = record(snapshot(value), [
        "format",
        "id",
        "instanceId",
        "siteId",
        "authorityId",
        "accountId",
        "runtimeInstanceId",
        "endpoint",
        "status",
        "approval",
        "credentialRef",
        "gatewayCredentialRef",
        "configuration",
        "createdAt",
        "updatedAt",
    ]);
    if (input.format !== "ulvia-source-installation/v1" || !isResourceId(input.authorityId)) {
        throw new TypeError("Invalid native Source installation format or authority identity");
    }
    const status = text(input.status);
    if (status !== "enabled" && status !== "disabled" && status !== "revoked") {
        throw new TypeError("Invalid Source installation status");
    }
    const approval = record(input.approval, ["source", "approvedAt", "approvedBy"]);
    const source = sourceReference(approval.source);
    const approvedAt = dateTime(approval.approvedAt);
    const createdAt = dateTime(input.createdAt);
    const updatedAt = dateTime(input.updatedAt);
    const times = [createdAt, approvedAt, updatedAt].map(Date.parse);
    if (times.some((time) => !Number.isFinite(time)) || times[0]! > times[1]! || times[1]! > times[2]!) {
        throw new TypeError("Source installation timestamps must bracket approval");
    }
    const credentialRef = credentialReference(input.credentialRef);
    const reverse =
        input.gatewayCredentialRef === undefined ? undefined : credentialReference(input.gatewayCredentialRef);
    if (credentialRef === reverse) {
        throw new TypeError("Source credential directions require different references");
    }
    return deepFreeze({
        format: "ulvia-source-installation/v1",
        id: identifier(input.id),
        instanceId: identifier(input.instanceId),
        siteId: identifier(input.siteId),
        authorityId: input.authorityId,
        accountId: identifier(input.accountId),
        runtimeInstanceId: identifier(input.runtimeInstanceId),
        endpoint: origin(input.endpoint),
        status,
        approval: { source, approvedAt, approvedBy: identifier(approval.approvedBy) },
        credentialRef,
        ...(reverse ? { gatewayCredentialRef: reverse } : {}),
        configuration: record(input.configuration),
        createdAt,
        updatedAt,
    });
}

/** This comparison must precede metadata, identity or durable receipt access. */
export function assertSourceScope(value: SourceScope, expected: SourceScope): void {
    identifier(value.instanceId);
    identifier(value.siteId);
    identifier(expected.instanceId);
    identifier(expected.siteId);
    if (value.instanceId !== expected.instanceId || value.siteId !== expected.siteId) {
        throw new TypeError("Source state belongs to another instance or site");
    }
}

export function parseSourceInstallationReference(value: unknown): SourceInstallationReference {
    const input = record(snapshot(value, 4096), ["instanceId", "siteId", "sourceId", "installationId"]);
    if (!isResourceId(input.sourceId)) {
        throw new TypeError("Source installation reference requires a Source identity");
    }
    return deepFreeze({
        instanceId: identifier(input.instanceId),
        siteId: identifier(input.siteId),
        sourceId: input.sourceId,
        installationId: identifier(input.installationId),
    });
}

export function validateSourceInstallation(value: unknown, source: AdmittedSourceRelease): SourceInstallation {
    const installation = parseSourceInstallation(value);
    assertSourceAdmission(source);
    const pin = installation.approval.source;
    if (
        pin.sourceId !== source.release.sourceId ||
        pin.version !== source.release.version ||
        pin.digest !== source.digest
    ) {
        throw new TypeError("Source installation approval requires the exact admitted Source");
    }
    const connection = source.release.connection;
    if (!connection || !connection.endpoint.allowedOrigins.includes(installation.endpoint)) {
        throw new TypeError("Source connection policy does not allow this installation endpoint");
    }
    validateSchemaValue(connection.configuration, installation.configuration);
    return installation;
}
