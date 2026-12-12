import type { SourceCapabilityGrants, SourceAuthorityCapability } from "../../interfaces/SourceSelectionPlan";
import { snapshot, record } from "../fields";
import { isResourceId, deepFreeze } from "ulvia-sources/language/exports/protocol";

const indices = new WeakMap<SourceCapabilityGrants, ReadonlySet<string>>();

export function parseSourceCapabilityGrants(value: unknown): SourceCapabilityGrants {
    const input = record(snapshot(value, 2 * 1024 * 1024), ["default", "denied"]);
    if (input.default !== "allow-selected" || !Array.isArray(input.denied) || input.denied.length > 4096) {
        throw new TypeError("Source grants require explicit allow-selected and bounded denials");
    }
    const seen = new Set<string>();
    const denied = input.denied.map((value) => {
        const row = record(value, ["sourceId", "capabilityId"]);
        if (
            !isResourceId(row.sourceId) ||
            typeof row.capabilityId !== "string" ||
            row.capabilityId.length > 128 ||
            !/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/u.test(row.capabilityId)
        ) {
            throw new TypeError("Invalid Source capability denial");
        }
        const key = `${row.sourceId}\0${row.capabilityId}`;
        if (seen.has(key)) {
            throw new TypeError("Duplicate Source capability denial");
        }
        seen.add(key);
        return { sourceId: row.sourceId, capabilityId: row.capabilityId };
    });
    denied.sort((a, b) => {
        const left = `${a.sourceId}\0${a.capabilityId}`;
        const right = `${b.sourceId}\0${b.capabilityId}`;
        return left < right ? -1 : left > right ? 1 : 0;
    });
    const policy = deepFreeze({ default: "allow-selected" as const, denied });
    indices.set(policy, seen);
    return policy;
}

/** A denial cannot be bypassed through a concrete, requested or declaring-owner alias. */
export function sourceCapabilityGranted(policy: SourceCapabilityGrants, target: SourceAuthorityCapability): boolean {
    const denied = indices.get(policy) ?? indices.get(parseSourceCapabilityGrants(policy))!;
    return [target.source.sourceId, target.requested.sourceId, target.owner.sourceId].every(
        (sourceId) => !denied.has(`${sourceId}\0${target.capabilityId}`),
    );
}
