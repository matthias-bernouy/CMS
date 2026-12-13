import type { SourceSelectionAuthority, SourceAuthorityCapability } from "@bernouy/ulvia-sources/runtime";
import type { SelectionAuthority, AuthorityCapability } from "@bernouy/ulvia-sources/execution/selections";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

/** Native aliases may duplicate a reviewed declaring capability; none can expand machine or browser delegation. */
export function assertNativeAuthoritySubset(
    current: SelectionAuthority,
    next: SourceSelectionAuthority,
    apiDigests: ReadonlyMap<string, string>,
) {
    const previous = (entry: AuthorityCapability) =>
        canonicalizeIJson({
            installationId: entry.selection.installationId,
            concrete: entry.selection.contractId,
            concreteVersion: entry.selection.version,
            concreteDigest: entry.selection.digest,
            owner: entry.contractId,
            version: entry.version,
            digest: entry.digest,
            capabilityId: entry.capabilityId,
            effect: entry.effect,
            sensitive: entry.sensitive,
            access: entry.access,
        });
    const native = (entry: SourceAuthorityCapability) => {
        const digest = apiDigests.get(`${entry.owner.sourceId}\0${entry.owner.version}`);
        const concreteDigest = apiDigests.get(`${entry.source.sourceId}\0${entry.source.version}`);
        if (!digest || !concreteDigest) {
            throw new Error("SYSTEM_SOURCE_STATE_UNKNOWN_AUTHORITY");
        }
        return canonicalizeIJson({
            installationId: entry.installationId,
            concrete: entry.source.sourceId,
            concreteVersion: entry.source.version,
            concreteDigest,
            owner: entry.owner.sourceId,
            version: entry.owner.version,
            digest,
            capabilityId: entry.capabilityId,
            effect: entry.effect,
            sensitive: entry.sensitive,
            access: entry.access,
        });
    };
    const machine = new Set(
        current.machine.map(
            (edge) =>
                `${edge.installationId}\0${edge.fromContractId ?? "*"}\0${previous(current.capabilities[edge.target]!)}`,
        ),
    );
    for (const edge of next.machine) {
        const source = next.sources[edge.source]!;
        const target = native(next.capabilities[edge.target]!);
        if (
            !machine.has(`${source.installationId}\0${source.source.sourceId}\0${target}`) &&
            !machine.has(`${source.installationId}\0*\0${target}`)
        ) {
            throw new Error("SYSTEM_SOURCE_STATE_MACHINE_EXPANSION");
        }
    }
    const delegated = new Set(
        current.delegated.map((edge) =>
            canonicalizeIJson([
                previous(current.capabilities[edge.source]!),
                previous(current.capabilities[edge.target]!),
            ]),
        ),
    );
    for (const edge of next.delegated) {
        if (
            !delegated.has(
                canonicalizeIJson([native(next.capabilities[edge.source]!), native(next.capabilities[edge.target]!)]),
            )
        ) {
            throw new Error("SYSTEM_SOURCE_STATE_DELEGATION_EXPANSION");
        }
    }
}
