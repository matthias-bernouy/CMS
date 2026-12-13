import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
import type { UlviaObjectSchema } from "@bernouy/ulvia-sources/language/schema";

/** Review only the public catalogue filter/result rename, retaining every schema constraint. */
export function priorSearchFields(capabilities: readonly CapabilityDefinition[]): readonly CapabilityDefinition[] {
    const searches = new Set([
        "catalogue-search",
        "artifacts.search",
        "repository.search",
        "repository.artifacts.search",
    ]);
    return capabilities.map((capability) => {
        if (!searches.has(capability.id)) {
            return capability;
        }
        const output = capability.output;
        const results = output.type === "object" ? output.properties.results : undefined;
        const input = rename(capability.input, "sourceId", "contractId");
        const kinds = input.properties.kinds;
        const expanded =
            kinds?.type === "array" &&
            kinds.items.type === "string" &&
            kinds.maxItems === 4 &&
            kinds.items.enum?.length === 5 &&
            ["collection", "bloc", "contract", "provider-manifest", "workflow"].every(
                (kind) => kinds.items.type === "string" && kinds.items.enum!.includes(kind),
            );
        return {
            ...capability,
            input: expanded
                ? { ...input, properties: { ...input.properties, kinds: { ...kinds, maxItems: 5 } } }
                : input,
            output:
                output.type === "object" && results?.type === "array" && results.items.type === "object"
                    ? {
                          ...output,
                          properties: {
                              ...output.properties,
                              results: { ...results, items: rename(results.items, "sourceIds", "contractIds") },
                          },
                      }
                    : output,
        };
    });
}

function rename(schema: UlviaObjectSchema, current: string, previous: string): UlviaObjectSchema {
    if (!Object.hasOwn(schema.properties, current) || Object.hasOwn(schema.properties, previous)) {
        return schema;
    }
    return {
        ...schema,
        properties: Object.fromEntries(
            Object.entries(schema.properties).map(([key, value]) => [key === current ? previous : key, value]),
        ),
        required: schema.required.map((key) => (key === current ? previous : key)),
    };
}
