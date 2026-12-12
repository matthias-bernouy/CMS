import { invalid } from "../../errors";
import { array, identifier, string, unique, record, keys } from "../../values";

export function parseBlocExampleMetadata(source: Record<string, unknown>, path: string) {
    string(source.description, 4096, `${path}.description`);
    if (!Array.isArray(source.categories) || source.categories.length === 0) {
        invalid("must contain at least one category", `${path}.categories`);
    }
    const metadata: { categories: string[]; examples?: string[]; defaultExample?: string } = { categories: [] };
    for (const field of ["categories", "examples"] as const) {
        if (source[field] !== undefined) {
            metadata[field] = array(source[field], 64, `${path}.${field}`).map((value, i) =>
                field === "examples"
                    ? identifier(value, `${path}.${field}[${i}]`)
                    : string(value, 120, `${path}.${field}[${i}]`),
            );
            unique(metadata[field]!, `${path}.${field}`);
        }
    }
    if (source.defaultExample !== undefined) {
        metadata.defaultExample = identifier(source.defaultExample, `${path}.defaultExample`);
    }
    return metadata;
}

/** Parse current metadata without accepting legacy memberships or example pointers. */
export function parseBlocDocumentMetadata(source: Record<string, unknown>, path: string, maximum: number) {
    const document = (value: unknown, field: string) => {
        const source = record(value, field);
        keys(source, ["html"], field);
        const html = string(source.html, maximum, `${field}.html`);
        if (!html.trim()) {
            invalid("document must not be blank", field);
        }
        return { html };
    };
    const tags =
        source.tags === undefined
            ? undefined
            : array(source.tags, 16, `${path}.tags`).map((value, i) => string(value, 120, `${path}.tags[${i}]`));
    if (tags) {
        unique(tags, `${path}.tags`);
    }
    if (source.catalogue !== "hidden" && source.presentation === undefined) {
        invalid("listed Bloc requires a presentation", `${path}.presentation`);
    }
    return {
        category: string(source.category, 120, `${path}.category`),
        ...(source.subcategory === undefined
            ? {}
            : { subcategory: string(source.subcategory, 120, `${path}.subcategory`) }),
        ...(tags === undefined ? {} : { tags }),
        initialDocument: document(source.initialDocument, `${path}.initialDocument`),
        ...(source.presentation === undefined
            ? {}
            : { presentation: document(source.presentation, `${path}.presentation`) }),
    };
}
