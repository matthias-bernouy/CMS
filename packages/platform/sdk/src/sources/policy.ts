import type { SourceDefinition } from "./interfaces";
import { normalizeSourceRequirements, normalizeSourceDelegation } from "@bernouy/ulvia-sources/execution";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";

/** Borrowed default executors retain their declaring Source's outbound constraints. */
export function assertDefaultSourcePolicy(source: SourceDefinition): void {
    const requirements = normalizeSourceRequirements(source.requires);
    const delegation = canonicalizeIJson(normalizeSourceDelegation(source.delegation) ?? null);
    const visited = new Set([source]);
    let parent = source.extends;
    while (parent) {
        if (visited.has(parent) || visited.size >= 24) {
            throw new TypeError("Cyclic or oversized Source default policy lineage");
        }
        visited.add(parent);
        for (const inherited of normalizeSourceRequirements(parent.requires)) {
            if (!requirements.some((declared) => canonicalizeIJson(declared) === canonicalizeIJson(inherited))) {
                throw new TypeError("Inherited Source defaults require their exact declared dependency policy");
            }
        }
        if (parent.delegation && delegation !== canonicalizeIJson(normalizeSourceDelegation(parent.delegation))) {
            throw new TypeError("Inherited Source defaults require their exact declared delegation policy");
        }
        parent = parent.extends;
    }
}
