import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { matchesStringFormat } from "@bernouy/ulvia-sources/language/validation";
import { sha256Digest } from "@bernouy/binary-media";
import {
    parseSourceInstallation,
    parseSourceRuntimeReport,
    parseSourceInstallationReference,
} from "@bernouy/ulvia-sources/runtime";
import type {
    SourceInstallation,
    SourceInstallationReference,
    SourceRuntimeObservation,
    StoredSourceInstallation,
} from "@bernouy/ulvia-sources/runtime";

export function captured(value: unknown, maximum = 1024 * 1024): unknown {
    return deepFreeze(parseStrictJson(canonicalizeIJson(value, 34), maximum, 34));
}
export function object(value: unknown, keys: readonly string[]): Record<string, unknown> {
    if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        Object.keys(value).some((key) => !keys.includes(key))
    ) {
        throw new TypeError("Invalid native Source state fields");
    }
    return value as Record<string, unknown>;
}
export function timestamp(value: unknown): string {
    if (
        typeof value !== "string" ||
        value.length > 64 ||
        !matchesStringFormat(value, "date-time") ||
        !Number.isFinite(Date.parse(value))
    ) {
        throw new TypeError("Invalid native Source state timestamp");
    }
    return value;
}
export function installationReference(value: SourceInstallation): SourceInstallationReference {
    return parseSourceInstallationReference({
        instanceId: value.instanceId,
        siteId: value.siteId,
        sourceId: value.approval.source.sourceId,
        installationId: value.id,
    });
}
export function referenceKey(reference: SourceInstallationReference): string {
    const ref = parseSourceInstallationReference(reference);
    return [ref.instanceId, ref.siteId, ref.sourceId, ref.installationId].join("\0");
}
export async function installationRecord(
    installation: SourceInstallation,
    revision: number,
    observation?: SourceRuntimeObservation,
): Promise<StoredSourceInstallation> {
    const value = parseSourceInstallation(installation);
    if (!Number.isSafeInteger(revision) || revision < 1) {
        throw new TypeError("Invalid native Source state revision");
    }
    let observed: SourceRuntimeObservation | undefined;
    if (observation !== undefined) {
        const row = object(captured(observation), ["observedAt", "report"]);
        const report = parseSourceRuntimeReport(row.report);
        if (
            canonicalizeIJson(report.source) !== canonicalizeIJson(value.approval.source) ||
            report.account.id !== value.accountId ||
            report.instanceId !== value.runtimeInstanceId
        ) {
            throw new TypeError("Stored Source observation disagrees with installation identity");
        }
        const observedAt = timestamp(row.observedAt);
        if (Date.parse(observedAt) < Date.parse(value.approval.approvedAt)) {
            throw new TypeError("Stored Source observation predates approval");
        }
        observed = { observedAt, report };
    }
    return deepFreeze({
        installation: value,
        revision,
        authorityDigest: await sha256Digest(new TextEncoder().encode(canonicalizeIJson(value))),
        ...(observed ? { observation: observed } : {}),
    });
}
export function assertMutable(value: StoredSourceInstallation, revision: number, now: string): void {
    if (!Number.isSafeInteger(revision) || revision !== value.revision || revision >= Number.MAX_SAFE_INTEGER) {
        throw new Error("SOURCE_REVISION_CONFLICT");
    }
    if (value.installation.status === "revoked") {
        throw new Error("SOURCE_REVOCATION_IS_TERMINAL");
    }
    const latest = Math.max(
        Date.parse(value.installation.updatedAt),
        value.observation ? Date.parse(value.observation.observedAt) : -Infinity,
    );
    if (Date.parse(timestamp(now)) < latest) {
        throw new Error("SOURCE_CLOCK_PREDATES_STORED_STATE");
    }
}
