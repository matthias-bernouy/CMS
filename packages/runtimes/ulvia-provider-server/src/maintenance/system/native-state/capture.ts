import { createHash } from "node:crypto";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { parseProviderInstallation, parseProviderRuntimeReport } from "@bernouy/ulvia-sources/execution/installations";
import { parseSourceInstallationReference, parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import type { OfficialSourceStateSnapshot } from "./interfaces";
import type { LoadedSystemArtifacts } from "../../../runtime/instances/system/artifacts";

export const isRetiredSource = (id: string) => id === "ulvia/provider.connections";

/** Only this offline boundary accepts the aggregate metadata already reviewed by the semantic recipe. */
export function captureOfficialSourceState(
    value: OfficialSourceStateSnapshot,
    artifacts: LoadedSystemArtifacts,
    endpoint: string,
) {
    const canonical = canonicalizeIJson(value, 34);
    const snapshot = deepFreeze(parseStrictJson(canonical, 4 * 1024 * 1024, 34)) as OfficialSourceStateSnapshot;
    const code = deepFreeze(
        parseStrictJson(canonicalizeIJson(artifacts.plan), 512 * 1024, 16),
    ) as LoadedSystemArtifacts["plan"];
    const reference = parseSourceInstallationReference({
        ...snapshot.scope,
        sourceId: "ulvia/cms.installations",
        installationId: "preflight",
    });
    const scope = Object.freeze({ instanceId: reference.instanceId, siteId: reference.siteId });
    const installation = parseProviderInstallation(snapshot.installation.installation);
    const report = parseProviderRuntimeReport(snapshot.installation.observation?.report);
    if (
        scope.siteId !== "default" ||
        installation.siteId !== scope.siteId ||
        installation.accountId !== scope.instanceId ||
        installation.providerId !== "ulvia/primary-provider" ||
        installation.providerId !== code.manifest.providerId ||
        installation.endpoint !== endpoint ||
        installation.status !== "enabled" ||
        report.instanceId !== scope.instanceId ||
        report.account.id !== scope.instanceId ||
        report.providerId !== installation.providerId ||
        report.manifest.digest !== code.manifest.digest ||
        report.manifest.version !== code.manifest.version ||
        installation.approval.manifestDigest !== code.manifest.digest ||
        installation.approval.manifestVersion !== code.manifest.version ||
        canonicalizeIJson(snapshot.plan.manifest) !== canonicalizeIJson(code.manifest) ||
        snapshot.plan.format !== "ulvia-source/v1" ||
        !Array.isArray(snapshot.plan.sources) ||
        snapshot.plan.sources.length < 1 ||
        snapshot.plan.sources.length > 128 ||
        snapshot.plan.sources.length !== snapshot.plan.contracts.length ||
        !Number.isSafeInteger(snapshot.installation.revision) ||
        snapshot.installation.revision < 1 ||
        snapshot.selected.siteId !== scope.siteId ||
        snapshot.selected.plan.siteId !== scope.siteId ||
        !Number.isSafeInteger(snapshot.selected.revision) ||
        snapshot.selected.revision < 1
    ) {
        throw new Error("SYSTEM_SOURCE_STATE_UNREVIEWED_SNAPSHOT");
    }
    const pins = snapshot.plan.sources.map(parseSourceReference);
    if (
        report.implementations.length !== snapshot.plan.contracts.length ||
        snapshot.plan.contracts.some(
            (pin) =>
                !report.implementations.some(
                    (entry) =>
                        entry.contractId === pin.contractId &&
                        entry.version === pin.version &&
                        entry.digest === pin.digest &&
                        entry.status === "ready",
                ),
        ) ||
        new Set(pins.map(({ sourceId }) => sourceId)).size !== pins.length ||
        pins.some(
            (pin) =>
                !snapshot.plan.contracts.some((api) => api.contractId === pin.sourceId && api.version === pin.version),
        ) ||
        snapshot.selected.plan.selections.some(
            (entry) => entry.siteId !== scope.siteId || entry.installationId !== installation.id,
        ) ||
        ["ulvia/cms.installations", "ulvia/cms.access"].some(
            (id) => !snapshot.selected.plan.selections.some(({ contractId }) => contractId === id),
        )
    ) {
        throw new Error("SYSTEM_SOURCE_STATE_EXTERNAL_OR_INCOMPLETE_SELECTION");
    }
    return {
        snapshot,
        scope,
        installation,
        pins,
        code,
        sources: Object.freeze([...artifacts.sources]),
        expectedSnapshotDigest: `sha256:${createHash("sha256").update(canonical).digest("hex")}`,
    };
}
