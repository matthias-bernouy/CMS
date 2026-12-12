import type { SourceSelectionDependency } from "../../interfaces/SourceSelectionPlan";
import type { SourceSelectionNode, SourceSelectionAlias } from "./resolution";
import { parseVersionRange, satisfiesVersionRange } from "ulvia-sources/language/exports/compatibility";

export function sourceSelectionDependencies(
    nodes: readonly SourceSelectionNode[],
    aliases: ReadonlyMap<string, SourceSelectionAlias>,
) {
    const dependencies: SourceSelectionDependency[] = [];
    const edges = new Map<SourceSelectionNode, SourceSelectionNode[]>();
    for (const node of nodes) {
        const { sourceId, version, digest } = node.selection;
        for (const requirement of node.view.release.requires) {
            if (dependencies.length >= 4096) {
                throw new TypeError("Source dependency inventory exceeds its bound");
            }
            const target = aliases.get(requirement.sourceId);
            dependencies.push({
                ...requirement,
                fromSource: { sourceId, version, digest },
                fromInstallationId: node.selection.installationId,
                present: !!target,
            });
            if (!target && requirement.optional) {
                continue;
            }
            if (
                !target ||
                !target.capabilities.some(({ definition }) => definition.id === requirement.capabilityId) ||
                !satisfiesVersionRange(
                    target.pin.version,
                    parseVersionRange(requirement.versionRange, "$.requires.versionRange"),
                )
            ) {
                throw new TypeError("Selected Sources do not satisfy an exact capability dependency");
            }
            // A Source may require one of its own capabilities (including a parent API alias).
            if (target.node !== node) {
                edges.set(node, [...(edges.get(node) ?? []), target.node]);
            }
        }
    }
    const active = new Set<SourceSelectionNode>();
    const heights = new Map<SourceSelectionNode, number>();
    function height(node: SourceSelectionNode): number {
        if (active.has(node)) {
            throw new TypeError("Source dependency graph is cyclic or exceeds its depth bound");
        }
        if (heights.has(node)) {
            return heights.get(node)!;
        }
        active.add(node);
        const depth = 1 + Math.max(0, ...(edges.get(node) ?? []).map(height));
        if (depth > 8) {
            throw new TypeError("Source dependency graph is cyclic or exceeds its depth bound");
        }
        active.delete(node);
        heights.set(node, depth);
        return depth;
    }
    for (const node of nodes) {
        height(node);
    }
    return dependencies;
}
