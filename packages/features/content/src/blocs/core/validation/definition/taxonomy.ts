import { ContentValidationError } from "content/application/core/validation/errors";
export function validateBlocTaxonomy(value: unknown): void {
    if (value === undefined) {
        return;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new ContentValidationError("taxonomy", "expected a contribution-scoped classification");
    }
    const source = value as Record<string, unknown>;
    const text = (value: unknown, maximum: number) =>
        typeof value === "string" && value.trim().length > 0 && value.length <= maximum;
    if (
        Object.keys(source).some((key) => !["source", "category", "subcategory", "tags"].includes(key)) ||
        !text(source.source, 193) ||
        !text(source.category, 120) ||
        (source.subcategory !== undefined && !text(source.subcategory, 120)) ||
        (source.tags !== undefined &&
            (!Array.isArray(source.tags) ||
                source.tags.length > 16 ||
                source.tags.some((tag) => !text(tag, 120)) ||
                new Set(source.tags).size !== source.tags.length))
    ) {
        throw new ContentValidationError("taxonomy", "invalid contribution classification keys");
    }
}
