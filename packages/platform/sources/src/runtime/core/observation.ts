import type { SourceInstallation, SourceRuntimeReport, SourceRuntimeObservation } from "../interfaces/SourceState";
import type { AdmittedSourceRelease } from "ulvia-sources/interfaces/SourceAdmission";
import { validateSourceInstallation } from "./installation";
import { snapshot, record, text, identifier, sourceReference, dateTime } from "./fields";
import { parseSemVer } from "ulvia-sources/language/core/parsing/identifiers";
import { deepFreeze } from "ulvia-sources/language/exports/protocol";
import { parseVersionRange, satisfiesVersionRange } from "ulvia-sources/language/exports/compatibility";

export const SOURCE_RUNTIME_REPORT_PATH = "/.ulvia/source/runtime/v1/report";

export function parseSourceRuntimeReport(value: unknown): SourceRuntimeReport {
    const input = record(snapshot(value), ["protocol", "source", "instanceId", "account", "build", "status"]);
    if (input.protocol !== "ulvia-source-runtime/v1") {
        throw new TypeError("Invalid native Source runtime protocol");
    }
    const status = text(input.status);
    if (status !== "ready" && status !== "setup-required" && status !== "unavailable") {
        throw new TypeError("Invalid Source runtime status");
    }
    const account = record(input.account, ["id", "label"]);
    const build = record(input.build, ["version", "digest"]);
    if (typeof build.digest !== "string" || !/^sha256:[a-f0-9]{64}$/u.test(build.digest)) {
        throw new TypeError("Source runtime build requires an exact SHA-256 identity");
    }
    return deepFreeze({
        protocol: "ulvia-source-runtime/v1",
        source: sourceReference(input.source),
        instanceId: identifier(input.instanceId),
        account: { id: identifier(account.id), label: text(account.label, 256) },
        build: { version: parseSemVer(build.version, "$.build.version"), digest: build.digest },
        status,
    });
}

/** Reports attest neither code correctness nor authority; they may only describe the approved target. */
export function validateSourceRuntimeReport(
    value: unknown,
    installed: SourceInstallation,
    source: AdmittedSourceRelease,
): SourceRuntimeReport {
    const installation = validateSourceInstallation(installed, source);
    const report = parseSourceRuntimeReport(value);
    if (
        report.source.sourceId !== source.release.sourceId ||
        report.source.version !== source.release.version ||
        report.source.digest !== source.digest ||
        report.account.id !== installation.accountId ||
        report.instanceId !== installation.runtimeInstanceId
    ) {
        throw new TypeError("Source runtime report disagrees with approved identity, account or release");
    }
    if (
        !satisfiesVersionRange(
            report.build.version,
            parseVersionRange(source.release.connection!.buildVersionRange, "$.connection.buildVersionRange"),
        )
    ) {
        throw new TypeError("Source runtime build version is outside the approved connection policy");
    }
    return report;
}

export function assertSourceRuntimeReady(
    installation: SourceInstallation,
    source: AdmittedSourceRelease,
    observation: SourceRuntimeObservation,
    clock: { now: string; maxAgeMs: number },
): SourceRuntimeReport {
    const input = record(snapshot(observation), ["observedAt", "report"]);
    const age = Date.parse(dateTime(clock.now)) - Date.parse(dateTime(input.observedAt));
    if (
        !Number.isFinite(age) ||
        !Number.isSafeInteger(clock.maxAgeMs) ||
        clock.maxAgeMs < 0 ||
        age < 0 ||
        age > clock.maxAgeMs ||
        Date.parse(dateTime(input.observedAt)) < Date.parse(dateTime(installation.approval.approvedAt)) ||
        Date.parse(dateTime(clock.now)) < Date.parse(dateTime(installation.updatedAt)) ||
        installation.status !== "enabled"
    ) {
        throw new TypeError("Source runtime observation is unavailable or stale");
    }
    const report = validateSourceRuntimeReport(input.report, installation, source);
    if (report.status !== "ready") {
        throw new TypeError("Source runtime is not ready");
    }
    return report;
}
