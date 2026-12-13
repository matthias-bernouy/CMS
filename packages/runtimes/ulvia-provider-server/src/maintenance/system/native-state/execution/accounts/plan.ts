import type { AccountEmailConfiguration } from "@bernouy/auth/email-templates";
import { accountEmailConfigurationSchema } from "@bernouy/auth/email-templates";
import type { OfficialSourceStateProposal } from "../../interfaces";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { assertSourceScope, parseSourceInstallationReference } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { createHash } from "node:crypto";
import { templateServiceIdentity } from "../../../../../runtime/authentication/templates/identity";
import { officialSourceIdentity } from "../../../../../runtime/instances/system/execution/sources/identity";

export type AccountSourceProposal = Pick<
    OfficialSourceStateProposal,
    "instanceId" | "siteId" | "expectedSnapshotDigest" | "installations"
>;

export interface AccountSourcePlan extends SourceScope {
    readonly format: "ulvia-official-account-source-plan/v1";
    readonly sourceSnapshotDigest: string;
    readonly previousIdentity: string;
    readonly nextIdentity: string;
    readonly before: AccountEmailConfiguration | null;
    readonly after: AccountEmailConfiguration | null;
}
export const accountSourcePlanDigest = (plan: AccountSourcePlan) =>
    `sha256:${createHash("sha256").update("ulvia-official-account-source-plan/v1\0").update(canonicalizeIJson(plan)).digest("hex")}`;

export function parseAccountSourcePlan(scope: SourceScope, value: unknown): AccountSourcePlan {
    const row = parseStrictJson(canonicalizeIJson(value, 8), 8192, 8) as AccountSourcePlan;
    assertSourceScope(scope, row);
    if (
        scope.siteId !== "default" ||
        !row ||
        Object.keys(row).sort().join(",") !==
            "after,before,format,instanceId,nextIdentity,previousIdentity,siteId,sourceSnapshotDigest" ||
        row.format !== "ulvia-official-account-source-plan/v1" ||
        !/^sha256:[a-f0-9]{64}$/u.test(row.sourceSnapshotDigest) ||
        !/^[a-f0-9]{64}$/u.test(row.previousIdentity) ||
        !/^[a-f0-9]{64}$/u.test(row.nextIdentity) ||
        row.previousIdentity === row.nextIdentity
    ) {
        throw new Error("SYSTEM_ACCOUNT_SOURCE_PLAN_INVALID");
    }
    const before = row.before === null ? null : accountEmailConfigurationSchema.parse(row.before);
    const after = row.after === null ? null : accountEmailConfigurationSchema.parse(row.after);
    if (
        before === null
            ? after !== null
            : before.revision === Number.MAX_SAFE_INTEGER ||
              !after ||
              after.revision !== before.revision + 1 ||
              (["emailVerification", "passwordReset"] as const).some(
                  (kind) =>
                      before[kind].source !== row.previousIdentity ||
                      after[kind].source !== row.nextIdentity ||
                      before[kind].id !== after[kind].id ||
                      before[kind].version !== after[kind].version,
              )
    ) {
        throw new Error("SYSTEM_ACCOUNT_SOURCE_PLAN_INVALID");
    }
    return deepFreeze({ ...row, before, after });
}

/** Only the reviewed official co-located association changes identity. Template IDs, versions and content stay intact. */
export function planAccountSource(
    proposal: AccountSourceProposal,
    before: AccountEmailConfiguration | null,
): AccountSourcePlan {
    const target = proposal.installations.find(
        ({ candidate }) => candidate.source.sourceId === "ulvia/cms.email-templates",
    )?.candidate;
    if (!target) {
        throw new Error("SYSTEM_ACCOUNT_SOURCE_TEMPLATES_MISSING");
    }
    const reference = parseSourceInstallationReference({
        instanceId: proposal.instanceId,
        siteId: proposal.siteId,
        sourceId: target.source.sourceId,
        installationId: target.id,
    });
    assertSourceScope(target, reference);
    if (
        target.accountId !== proposal.instanceId ||
        target.authorityId !== "ulvia/primary-provider" ||
        target.runtimeInstanceId !== officialSourceIdentity(reference).runtimeInstanceId
    ) {
        throw new Error("SYSTEM_ACCOUNT_SOURCE_TARGET_MISMATCH");
    }
    const previousIdentity = templateServiceIdentity({
        installationId: target.id,
        endpoint: target.endpoint,
        accountId: target.accountId,
        instanceId: proposal.instanceId,
    });
    const nextIdentity = templateServiceIdentity({
        installationId: target.id,
        endpoint: target.endpoint,
        accountId: target.accountId,
        instanceId: target.runtimeInstanceId,
    });
    return parseAccountSourcePlan(proposal, {
        format: "ulvia-official-account-source-plan/v1",
        instanceId: proposal.instanceId,
        siteId: proposal.siteId,
        sourceSnapshotDigest: proposal.expectedSnapshotDigest,
        previousIdentity,
        nextIdentity,
        before,
        after: before
            ? {
                  revision: before.revision + 1,
                  emailVerification: { ...before.emailVerification, source: nextIdentity },
                  passwordReset: { ...before.passwordReset, source: nextIdentity },
              }
            : null,
    });
}
