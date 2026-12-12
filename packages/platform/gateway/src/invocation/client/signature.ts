import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
/** Preview only: preserve result field names/enums, with explicit truncation and bounded expansion. */
export function compactSignature(capability: CapabilityDefinition, includeInput: boolean) {
    let nodes = 0;
    function shape(value: unknown, depth: number): Record<string, unknown> {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            return { type: "unknown", truncated: true };
        }
        const schema = value as Record<string, any>;
        const result: Record<string, unknown> = { type: schema.type ?? "unknown" };
        if (schema.nullable) {
            result.nullable = true;
        }
        if (Array.isArray(schema.enum)) {
            if (schema.enum.length <= 16 && JSON.stringify(schema.enum).length <= 1024) {
                result.enum = schema.enum;
            } else {
                result.truncated = true;
            }
        }
        if (++nodes > 128 || depth >= 4) {
            if (schema.properties || schema.items) {
                result.truncated = true;
            }
            return result;
        }
        if (schema.type === "object" && schema.properties) {
            const properties = Object.entries(schema.properties);
            result.properties = Object.fromEntries(
                properties.slice(0, 24).map(([name, child]) => [name, shape(child, depth + 1)]),
            );
            if (properties.length > 24) {
                result.truncated = true;
            }
        } else if (schema.type === "array") {
            result.items = shape(schema.items, depth + 1);
        } else if (schema.type === undefined) {
            result.truncated = true;
        }
        return result;
    }
    const outputShape = shape(capability.output, 0);
    const input = capability.input;
    return {
        ...(includeInput
            ? new TextEncoder().encode(JSON.stringify(input)).byteLength <= 8192
                ? { input }
                : { inputSchemaOmitted: true }
            : {}),
        ...(new TextEncoder().encode(JSON.stringify(outputShape)).byteLength <= 8192
            ? { outputShape }
            : { outputShapeOmitted: true }),
    };
}
/** An admitted query returning an items array is a useful list candidate even when its ID says get. */
export function collectionTerms(capability: CapabilityDefinition): readonly string[] {
    const output = capability.output;
    return capability.behavior.effect === "query" &&
        output.type === "object" &&
        output.properties.items?.type === "array"
        ? ["list browse paginate"]
        : [];
}
