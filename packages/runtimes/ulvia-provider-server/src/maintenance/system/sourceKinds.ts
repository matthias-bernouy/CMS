import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";

/** Reviewed epoch conversion: the new kind is opt-in; all prior fields/bindings retain their shapes. */
export function priorSourceKinds(capabilities: readonly CapabilityDefinition[]): readonly CapabilityDefinition[] {
    const known = new Set(["source", "collection", "bloc", "contract", "provider-manifest", "workflow"]);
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
                    entry.includes("collection") &&
                    entry.every((kind) => typeof kind === "string" && known.has(kind))
                        ? entry.filter((kind) => kind !== "source")
                        : walk(entry),
                ]),
            );
        }
        return value;
    }
    return walk(capabilities) as readonly CapabilityDefinition[];
}
