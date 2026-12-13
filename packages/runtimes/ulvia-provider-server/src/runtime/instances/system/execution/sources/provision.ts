import { createHash, randomBytes } from "node:crypto";
import type { SourceCredentialStore } from "@bernouy/cms-gateway/source/credentials";
import type { SourceInstallationCandidate } from "@bernouy/repository/sources/runtime";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { parseSourceReference } from "@bernouy/ulvia-sources/runtime";
import type { SystemInstallationPlan, ProviderInstanceTransitionExecution } from "@bernouy/ulvia-provider";
import { canonicalizeIJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { InstanceComposition } from "../../../composition/ProviderInstanceHost";
import { officialSourceIdentity } from "./identity";

export type ProvisioningKeys = Pick<SourceCredentialStore, "create" | "state" | "read">;
export function localCandidates(scope: SourceScope, plan: SystemInstallationPlan, endpoint: string) {
    if (!plan.sources?.length || plan.format !== "ulvia-source/v1") {
        throw new Error("Missing explicit system Source plan");
    }
    return plan.sources
        .filter((pin) => pin.sourceId !== "ulvia/provider.connections")
        .map((value) => {
            const source = parseSourceReference(value);
            const id =
                "official:" +
                createHash("sha256")
                    .update(canonicalizeIJson({ ...scope, sourceId: source.sourceId }))
                    .digest("hex");
            return deepFreeze({
                ...scope,
                id,
                source,
                endpoint,
                configuration: {},
                authorityId: plan.manifest.providerId,
                accountId: scope.instanceId,
                ...officialSourceIdentity({ ...scope, sourceId: source.sourceId, installationId: id }),
            });
        });
}

export async function provisionLocalSource(
    composition: Pick<InstanceComposition, "sourceGateway" | "sources">,
    credentials: ProvisioningKeys,
    candidate: SourceInstallationCandidate,
    execution: ProviderInstanceTransitionExecution,
) {
    const { scope, installations } = composition.sourceGateway;
    const reference = { ...scope, sourceId: candidate.source.sourceId, installationId: candidate.id };
    execution.throwIfLeaseLost();
    const existing = await installations.get(reference);
    if (existing) {
        const {
            approval,
            format: _format,
            createdAt: _created,
            updatedAt: _updated,
            status,
            ...fields
        } = existing.installation;
        if (
            status !== "enabled" ||
            approval.approvedBy !== "system:source-provisioner" ||
            canonicalizeIJson({ ...fields, source: approval.source }) !== canonicalizeIJson(candidate)
        ) {
            throw new Error("Local Source provisioning conflicts with existing approval");
        }
    }
    if (!candidate.gatewayCredentialRef) {
        throw new Error("Local Sources require return credentials");
    }
    // Mount the exact shipped implementation before key creation. No predecessor token or observation is copied.
    const report = existing ? undefined : await composition.sources.preview(candidate);
    for (const direction of ["forward", "return"] as const) {
        const credentialRef = direction === "forward" ? candidate.credentialRef : candidate.gatewayCredentialRef;
        const identity = { ...reference, direction, credentialRef };
        const previous = await credentials.state(identity);
        if (previous || existing) {
            if (previous?.status !== "active" || previous.revision !== 1 || !(await credentials.read(identity))) {
                throw new Error("Source provisioning credential conflict");
            }
        } else {
            execution.throwIfLeaseLost();
            await credentials.create({ identity, secret: randomBytes(48).toString("base64url") });
        }
    }
    execution.throwIfLeaseLost();
    if (!existing) {
        await installations.approve(
            { candidate, report, preparedAt: new Date().toISOString(), approvedBy: "system:source-provisioner" },
            async () => execution.throwIfLeaseLost(),
        );
    }
    execution.throwIfLeaseLost();
}
