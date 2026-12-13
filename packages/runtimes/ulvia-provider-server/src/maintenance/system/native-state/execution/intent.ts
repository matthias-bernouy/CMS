import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope, parseSourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { matchesStringFormat } from "@bernouy/ulvia-sources/language/validation";
import { createHash } from "node:crypto";
import type { OfficialSourceStateProposal } from "../interfaces";
import { parseOfficialSourceStateProposal } from "./proposal-schema";

export const SOURCE_STATE_INTENT_BYTES = 9 * 1024 * 1024;
export interface OfficialSourceStateIntent extends SourceScope {
    readonly format: "ulvia-official-source-state-intent/v1";
    readonly proposal: OfficialSourceStateProposal;
    readonly approvedAt: string;
    readonly approvedBy: "operator:source-state-v1";
}
export interface StoredOfficialSourceStateIntent {
    readonly intent: OfficialSourceStateIntent;
    readonly digest: string;
    readonly completed: boolean;
}
export function sourceStateScope(value: SourceScope): SourceScope {
    const ref = parseSourceInstallationReference({
        ...value,
        sourceId: "ulvia/cms.installations",
        installationId: "intent",
    });
    return Object.freeze({ instanceId: ref.instanceId, siteId: ref.siteId });
}
export const sourceStateScopeKey = (scope: SourceScope) => `${scope.instanceId}\0${scope.siteId}`;
export function sourceStateIntentDigest(canonical: string) {
    return `sha256:${createHash("sha256").update(canonical).digest("hex")}`;
}
export function sourceStateApprovalTime(value: string) {
    if (
        typeof value !== "string" ||
        value.length > 64 ||
        !matchesStringFormat(value, "date-time") ||
        !Number.isFinite(Date.parse(value))
    ) {
        throw new Error("SYSTEM_SOURCE_STATE_INTENT_TIME_INVALID");
    }
    return value;
}
export function captureSourceStateIntent(value: unknown, scope: SourceScope): OfficialSourceStateIntent {
    const input = parseStrictJson(
        canonicalizeIJson(value, 40),
        SOURCE_STATE_INTENT_BYTES,
        40,
    ) as OfficialSourceStateIntent;
    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).sort().join(",") !== "approvedAt,approvedBy,format,instanceId,proposal,siteId" ||
        input.format !== "ulvia-official-source-state-intent/v1" ||
        input.approvedBy !== "operator:source-state-v1" ||
        input.proposal?.format !== "ulvia-official-source-state-proposal/v1" ||
        input.proposal.runtimeReadiness !== "not-evaluated"
    ) {
        throw new Error("SYSTEM_SOURCE_STATE_INTENT_INVALID");
    }
    assertSourceScope(input, scope);
    const proposal = parseOfficialSourceStateProposal(input.proposal);
    assertSourceScope(proposal, scope);
    sourceStateApprovalTime(input.approvedAt);
    return deepFreeze({ ...input, proposal });
}
