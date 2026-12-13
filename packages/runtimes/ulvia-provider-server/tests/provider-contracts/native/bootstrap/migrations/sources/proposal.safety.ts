import { expect } from "bun:test";
import type { LoadedSystemArtifacts } from "../../../../../../src/runtime/instances/system/artifacts";
import type { OfficialSourceStateSnapshot } from "../../../../../../src/maintenance/system/native-state/interfaces";
import { proposeOfficialSourceState } from "../../../../../../src/maintenance/system/native-state/proposal";
import { parseOfficialSourceStateProposal } from "../../../../../../src/maintenance/system/native-state/execution/proposal-schema";

/** Pure safety controls share the fully reviewed known snapshot, without additional database setup. */
export async function assertProposalSafety(
    snapshot: OfficialSourceStateSnapshot,
    artifacts: LoadedSystemArtifacts,
    endpoint: string,
    now: string,
) {
    const selected = snapshot.selected;
    const denied = {
        ...snapshot,
        selected: {
            ...selected,
            grants: {
                default: "allow-selected" as const,
                denied: [{ contractId: "ulvia/cms.observability", capabilityId: "logs.append" }],
            },
        },
    };
    const restricted = await proposeOfficialSourceState(denied, artifacts, endpoint, now);
    expect(parseOfficialSourceStateProposal(JSON.parse(JSON.stringify(restricted)))).toEqual(restricted);
    expect(restricted.grants.denied).toEqual([{ sourceId: "ulvia/cms.observability", capabilityId: "logs.append" }]);
    expect(
        restricted.authority.capabilities.some(
            (entry) => entry.source.sourceId === "ulvia/cms.observability" && entry.capabilityId === "logs.append",
        ),
    ).toBe(false);
    for (const [field, error] of [
        ["machine", "MACHINE_EXPANSION"],
        ["delegated", "DELEGATION_EXPANSION"],
    ] as const) {
        const incomplete = {
            ...snapshot,
            selected: {
                ...selected,
                plan: { ...selected.plan, authority: { ...selected.plan.authority, [field]: [] } },
            },
        };
        await expect(proposeOfficialSourceState(incomplete, artifacts, endpoint, now)).rejects.toThrow(error);
    }
    const mutable = { ...snapshot, scope: { ...snapshot.scope } };
    const pending = proposeOfficialSourceState(mutable, artifacts, endpoint, now);
    mutable.scope.instanceId = "changed-after-review-start";
    expect((await pending).instanceId).toBe(snapshot.scope.instanceId);
}
