import { createHash } from "node:crypto";
import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import type { SourceScope, SourceSelection, StoredSourceInstallation } from "@bernouy/ulvia-sources/runtime";
import {
    assertSourceScope,
    validateSourceInstallation,
    assertSourceRuntimeReady,
} from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { SourceGatewayError } from "./errors";

export function sourceRouteInstallation(
    scope: SourceScope,
    selection: SourceSelection,
    source: AdmittedSourceRelease,
    value: unknown,
    now: string,
    maxAgeMs: number,
): StoredSourceInstallation {
    const row = parseStrictJson(canonicalizeIJson(value, 34), 1024 * 1024, 34) as StoredSourceInstallation;
    if (
        !row ||
        typeof row !== "object" ||
        Object.keys(row).some((key) => !["installation", "revision", "authorityDigest", "observation"].includes(key)) ||
        !Number.isSafeInteger(row.revision) ||
        row.revision < 1
    ) {
        throw new SourceGatewayError("invalid_route", "Selected Source installation record is malformed");
    }
    const installation = validateSourceInstallation(row.installation, source);
    assertSourceScope(installation, scope);
    const authorityDigest = `sha256:${createHash("sha256").update(canonicalizeIJson(installation)).digest("hex")}`;
    if (installation.id !== selection.installationId || row.authorityDigest !== authorityDigest) {
        throw new SourceGatewayError("invalid_route", "Source installation coordinate or authority digest mismatch");
    }
    if (installation.status !== "enabled") {
        throw new SourceGatewayError("installation_unavailable", "Selected Source installation is not enabled");
    }
    if (!row.observation) {
        throw new SourceGatewayError("not_ready", "Selected Source has no runtime observation");
    }
    try {
        const report = assertSourceRuntimeReady(installation, source, row.observation, { now, maxAgeMs });
        return Object.freeze({
            installation,
            revision: row.revision,
            authorityDigest,
            observation: Object.freeze({ observedAt: row.observation.observedAt, report }),
        });
    } catch (cause) {
        throw new SourceGatewayError("not_ready", "Selected Source has no fresh ready runtime observation", { cause });
    }
}
