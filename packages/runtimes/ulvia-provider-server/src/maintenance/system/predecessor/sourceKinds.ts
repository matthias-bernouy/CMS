import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";

/** Offline epoch review only: expand the unified catalogue kind to its two predecessor kinds. */
export function priorSourceKinds(capabilities: readonly CapabilityDefinition[]): readonly CapabilityDefinition[] {
    const known = new Set(["source", "collection", "bloc", "workflow"]);
    function walk(value: unknown): unknown {
        if (Array.isArray(value)) {
            return value.map(walk);
        }
        if (value && typeof value === "object") {
            return Object.fromEntries(
                Object.entries(value).map(([key, entry]) => [
                    key,
                    key === "enum" &&
                    Array.isArray(entry) &&
                    entry.includes("source") &&
                    entry.length > 1 &&
                    entry.every((kind) => typeof kind === "string" && known.has(kind))
                        ? entry.flatMap((kind) => (kind === "source" ? ["contract", "provider-manifest"] : [kind]))
                        : walk(entry),
                ]),
            );
        }
        return value;
    }
    return walk(capabilities) as readonly CapabilityDefinition[];
}
