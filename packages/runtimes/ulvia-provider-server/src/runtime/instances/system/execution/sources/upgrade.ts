import type { SourceReference } from "@bernouy/ulvia-sources";
import type { SourceInstallationCandidate } from "@bernouy/repository/sources/runtime";
import type { ProviderInstanceTransitionExecution } from "@bernouy/ulvia-provider";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { InstanceComposition } from "../../../composition/ProviderInstanceHost";
import type { ProvisioningKeys } from "./provision";

type Composition = Pick<InstanceComposition, "sources" | "sourceGateway">;

/** A migrated installation may have an opaque id and rotated key references. Never allocate replacements. */
export async function retainedCandidate(
    composition: Composition,
    target: SourceInstallationCandidate,
    before: SourceReference,
) {
    const { installations } = composition.sourceGateway;
    const page = await installations.page({ sourceId: target.source.sourceId, limit: 100 });
    const local = page.items.filter(
        ({ installation: row }) => row.endpoint === target.endpoint && row.accountId === target.accountId,
    );
    const stored = local[0];
    if (page.nextCursor || local.length !== 1 || !stored) {
        throw new Error("Cannot identify a unique local Source to upgrade");
    }
    const { format, createdAt, updatedAt, approval, status, ...fields } = stored.installation;
    if (
        status === "revoked" ||
        fields.authorityId !== target.authorityId ||
        fields.runtimeInstanceId !== target.runtimeInstanceId ||
        !fields.gatewayCredentialRef ||
        ![before, target.source].some((pin) => canonicalizeIJson(pin) === canonicalizeIJson(approval.source))
    ) {
        throw new Error("Local Source approval changed during upgrade");
    }
    return { stored, candidate: { ...fields, source: target.source } };
}

export async function upgradeLocalSource(
    composition: Composition,
    credentials: ProvisioningKeys,
    target: SourceInstallationCandidate,
    before: SourceReference,
    execution: ProviderInstanceTransitionExecution,
) {
    execution.throwIfLeaseLost();
    const { stored, candidate } = await retainedCandidate(composition, target, before);
    const { scope, installations } = composition.sourceGateway;
    const reference = { ...scope, sourceId: before.sourceId, installationId: candidate.id };
    for (const direction of ["forward", "return"] as const) {
        const credentialRef = direction === "forward" ? candidate.credentialRef : candidate.gatewayCredentialRef!;
        const identity = { ...reference, direction, credentialRef };
        if ((await credentials.state(identity))?.status !== "active" || !(await credentials.read(identity))) {
            throw new Error("Missing active local Source credential during upgrade");
        }
    }
    execution.throwIfLeaseLost();
    if (stored.installation.approval.source.digest !== candidate.source.digest) {
        const report = await composition.sources.preview(candidate);
        await installations.upgrade(
            reference,
            stored.revision,
            before,
            {
                candidate,
                report,
                preparedAt: new Date().toISOString(),
                approvedBy: "system:source-provisioner",
            },
            async () => execution.throwIfLeaseLost(),
        );
    }
    execution.throwIfLeaseLost();
}
