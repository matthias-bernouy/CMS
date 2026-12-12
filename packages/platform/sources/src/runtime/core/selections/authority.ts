import type {
    SourceCapabilityGrants,
    SourceSelectionAuthority,
    SourceAuthorityCapability,
} from "../../interfaces/SourceSelectionPlan";
import type { SourceSelectionNode, SourceSelectionAlias } from "./resolution";
import { sourceCapabilityGranted } from "./grants";

/** Expand exact potential grants only; authenticated actors and live tenant state remain host-owned. */
export function sourceSelectionAuthority(
    nodes: readonly SourceSelectionNode[],
    aliases: ReadonlyMap<string, SourceSelectionAlias>,
    grants: SourceCapabilityGrants,
): SourceSelectionAuthority {
    const capabilities: SourceAuthorityCapability[] = [];
    const targets = new Map<string, number>();
    let candidates = 0;
    for (const alias of aliases.values()) {
        for (const { definition, owner } of alias.capabilities) {
            if (++candidates > 8192) {
                throw new TypeError("Source authority capability inventory exceeds its bound");
            }
            const { sourceId, version, digest, installationId } = alias.node.selection;
            const entry = {
                source: { sourceId, version, digest },
                requested: alias.pin,
                owner,
                installationId,
                capabilityId: definition.id,
                effect: definition.behavior.effect,
                sensitive: definition.behavior.sensitive,
                access: definition.access,
            };
            if (!sourceCapabilityGranted(grants, entry)) {
                continue;
            }
            targets.set(`${alias.pin.sourceId}\0${definition.id}`, capabilities.length);
            capabilities.push(entry);
        }
    }
    const machine: { source: number; target: number }[] = [];
    const delegated: { source: number; target: number }[] = [];
    let pairs = 0;
    for (const [sourceIndex, node] of nodes.entries()) {
        for (const requirement of node.view.release.requires) {
            const target = targets.get(`${requirement.sourceId}\0${requirement.capabilityId}`);
            if (target === undefined) {
                continue;
            }
            if (machine.length >= 1024) {
                throw new TypeError("Source machine authority expansion exceeds its bound");
            }
            machine.push({ source: sourceIndex, target });
        }
        const policy = node.view.release.delegation;
        if (!policy) {
            continue;
        }
        for (const [origin, from] of capabilities.entries()) {
            if (
                from.source.sourceId !== node.selection.sourceId ||
                (!policy.sources.includes("*") && !policy.sources.includes(from.capabilityId))
            ) {
                continue;
            }
            for (const [target, to] of capabilities.entries()) {
                if (++pairs > 262144) {
                    throw new TypeError("Source delegation review exceeds its comparison budget");
                }
                if (from.effect === "query" && to.effect !== "query") {
                    continue;
                }
                if (
                    !policy.allow.some(
                        (rule) =>
                            (rule.sourceId === "*" || rule.sourceId === to.requested.sourceId) &&
                            (rule.capabilityId === "*" || rule.capabilityId === to.capabilityId) &&
                            (rule.effect === "*" || rule.effect === to.effect) &&
                            (rule.sensitive === undefined || rule.sensitive === to.sensitive),
                    )
                ) {
                    continue;
                }
                if (delegated.length >= 1024) {
                    throw new TypeError("Source delegated authority expansion exceeds its bound");
                }
                delegated.push({ source: origin, target });
            }
        }
    }
    return {
        sources: nodes.map(({ selection, installation }) => ({
            source: { sourceId: selection.sourceId, version: selection.version, digest: selection.digest },
            installationId: selection.installationId,
            authorityId: installation.authorityId,
            runtimeInstanceId: installation.runtimeInstanceId,
            accountId: installation.accountId,
            endpoint: installation.endpoint,
        })),
        capabilities,
        machine,
        delegated,
    };
}
