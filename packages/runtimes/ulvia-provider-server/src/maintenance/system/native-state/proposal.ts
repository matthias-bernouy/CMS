import type { AdmittedSourceRelease } from "@bernouy/ulvia-sources";
import { assertAdmittedSource } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import {
    parseSourceCapabilityGrants,
    planSourceSelections,
    validateSourceInstallation,
} from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import type { LoadedSystemArtifacts } from "../../../runtime/instances/system/artifacts";
import { officialSourceIdentity } from "../../../runtime/instances/system/execution/sources/identity";
import type { OfficialSourceStateSnapshot, OfficialSourceStateProposal } from "./interfaces";
import { captureOfficialSourceState, isRetiredSource } from "./capture";
import { assertNativeAuthoritySubset } from "./authority";

/** Pure proposal: no credential generation, observation, persistence or executable predecessor import. */
export async function proposeOfficialSourceState(
    value: OfficialSourceStateSnapshot,
    artifacts: LoadedSystemArtifacts,
    endpoint: string,
    now: string,
): Promise<OfficialSourceStateProposal> {
    const {
        snapshot,
        scope,
        installation: previous,
        pins,
        code,
        sources,
        expectedSnapshotDigest,
    } = captureOfficialSourceState(value, artifacts, endpoint);
    const inventory = new Map<string, AdmittedSourceRelease>();
    const apiDigests = new Map<string, string>();
    let bytes = 0;
    if (sources.length > 128) {
        throw new Error("SYSTEM_SOURCE_STATE_INVENTORY_BOUND");
    }
    for (const source of sources) {
        assertAdmittedSource(source);
        bytes += Buffer.byteLength(source.canonicalJson);
        const key = `${source.release.sourceId}\0${source.release.version}`;
        if (bytes > 32 * 1024 * 1024 || inventory.has(key)) {
            throw new Error("SYSTEM_SOURCE_STATE_INVENTORY_BOUND");
        }
        inventory.set(key, source);
    }
    for (const [key, source] of inventory) {
        apiDigests.set(key, (await sourceExecutionProjection(source)).api.digest);
    }
    const installations: OfficialSourceStateProposal["installations"][number][] = [];
    const offered = new Map<string, OfficialSourceStateProposal["installations"][number]>();
    for (const pin of pins) {
        if (isRetiredSource(pin.sourceId)) {
            continue;
        }
        const source = inventory.get(`${pin.sourceId}\0${pin.version}`);
        if (
            !source?.release.connection ||
            source.digest !== pin.digest ||
            !code.sources?.some((entry) => canonicalizeIJson(entry) === canonicalizeIJson(pin)) ||
            !snapshot.plan.contracts.some(
                (entry) =>
                    entry.contractId === pin.sourceId &&
                    entry.version === pin.version &&
                    entry.digest === apiDigests.get(`${pin.sourceId}\0${pin.version}`),
            )
        ) {
            throw new Error("SYSTEM_SOURCE_STATE_UNSUPPORTED_SOURCE");
        }
        const identity = officialSourceIdentity({ ...scope, sourceId: pin.sourceId, installationId: previous.id });
        const candidate = {
            ...scope,
            id: previous.id,
            source: pin,
            authorityId: previous.providerId,
            accountId: previous.accountId,
            endpoint: previous.endpoint,
            configuration: previous.configuration,
            ...identity,
        };
        const entry = { candidate, status: "enabled" as const, createdAt: previous.createdAt };
        offered.set(pin.sourceId, entry);
        installations.push(entry);
    }
    const selections = snapshot.selected.plan.selections
        .filter(({ contractId }) => !isRetiredSource(contractId))
        .map((selected) => {
            const entry = offered.get(selected.contractId);
            if (
                !entry ||
                entry.candidate.source.version !== selected.version ||
                apiDigests.get(`${selected.contractId}\0${selected.version}`) !== selected.digest
            ) {
                throw new Error("SYSTEM_SOURCE_STATE_SELECTION_MISMATCH");
            }
            return { ...scope, ...entry.candidate.source, installationId: previous.id };
        });
    const grants = parseSourceCapabilityGrants({
        default: snapshot.selected.grants.default,
        denied: snapshot.selected.grants.denied.map(({ contractId: sourceId, capabilityId }) => ({
            sourceId,
            capabilityId,
        })),
    });
    const prepared = installations.map(({ candidate, createdAt, status }) => {
        const { source: pin, ...fields } = candidate;
        const source = inventory.get(`${pin.sourceId}\0${pin.version}`)!;
        if (Date.parse(now) < Date.parse(source.release.publishedAt)) {
            throw new Error("SYSTEM_SOURCE_STATE_APPROVAL_PREDATES_SOURCE");
        }
        return validateSourceInstallation(
            {
                ...fields,
                format: "ulvia-source-installation/v1",
                status,
                createdAt,
                updatedAt: now,
                approval: { source: pin, approvedAt: now, approvedBy: "operator:source-state-v1" },
            },
            source,
        );
    });
    const catalogue = {
        get: async (id: string, version: string) => inventory.get(`${id}\0${version}`) ?? null,
        isSelectable: async (id: string, version: string) => inventory.has(`${id}\0${version}`),
    };
    const review = await planSourceSelections(scope, selections, {
        installations: prepared,
        sources: catalogue,
        grants,
    });
    assertNativeAuthoritySubset(snapshot.selected.plan.authority, review.authority, apiDigests);
    installations.sort((left, right) =>
        left.candidate.source.sourceId < right.candidate.source.sourceId
            ? -1
            : left.candidate.source.sourceId > right.candidate.source.sourceId
              ? 1
              : 0,
    );
    const proposal = {
        format: "ulvia-official-source-state-proposal/v1" as const,
        ...scope,
        expectedSnapshotDigest,
        installations,
        selections: review.selections,
        grants,
        authority: review.authority,
        retired: pins
            .filter(({ sourceId }) => isRetiredSource(sourceId))
            .map(({ sourceId }) => sourceId)
            .sort(),
        runtimeReadiness: "not-evaluated" as const,
    };
    if (Buffer.byteLength(canonicalizeIJson(proposal)) > 8 * 1024 * 1024) {
        throw new Error("SYSTEM_SOURCE_STATE_PROPOSAL_BOUND");
    }
    return deepFreeze(proposal);
}
