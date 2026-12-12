import { parseSourceSnapshot, canonicalSourceSnapshot } from "repository/repository/authoring/snapshot";
import { parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
export type BlocCategoryMapping = { category: string; subcategory?: string; tags?: readonly string[] };
export type CollectionSourceConversionIssue = {
    path: string;
    code: string;
    message: string;
    severity: "error" | "warning";
};

/** Produce a new authoring draft. Original snapshots and immutable releases are never written. */
export function convertCollectionSourcesToV2(
    sourceJson: string,
    mappings: Readonly<Record<string, BlocCategoryMapping>> = {},
) {
    const source = parseSourceSnapshot(sourceJson);
    const files = new Map(source.files.map(({ path, content }) => [path, content]));
    const root = json(files.get("definition.json")!);
    const diagnostics: CollectionSourceConversionIssue[] = [];
    let omittedDiagnostics = 0;
    let errors = 0;
    const issue = (path: string, code: string, message: string, severity: "error" | "warning" = "error") => {
        if (severity === "error") {
            errors++;
        }
        if (diagnostics.length < 128) {
            diagnostics.push({ path, code, message, severity });
        } else {
            omittedDiagnostics++;
        }
    };
    if (root.protocol === "ulvia-collection/v2") {
        return {
            valid: true,
            changed: false,
            needsNewVersion: false,
            sourceJson: canonicalSourceSnapshot(source),
            diagnostics,
            omittedDiagnostics,
        };
    }
    if (root.protocol !== "ulvia-collection/v1") {
        throw new TypeError("Unsupported source collection protocol");
    }
    const examples = new Map<string, string>();
    for (const [path, content] of files) {
        if (path.startsWith("examples/") && path.endsWith("/definition.json")) {
            const definition = json(content);
            if (typeof definition.id !== "string" || examples.has(definition.id)) {
                issue(path, "example.identity", "Example identities must be declared and unique");
                continue;
            }
            const document = files.get(path.replace(/definition\.json$/, "document.html"));
            if (document !== undefined) {
                examples.set(definition.id, document);
            }
        }
    }
    const known = new Set<string>();
    for (const [path, content] of [...files]) {
        if (!isBlocDefinition(path, files)) {
            continue;
        }
        const bloc = json(content);
        if (typeof bloc.id !== "string" || known.has(bloc.id)) {
            issue(path, "bloc.identity", "Bloc identities must be declared and unique");
            continue;
        }
        known.add(bloc.id);
        const directory = path.slice(0, -"definition.json".length);
        const initial =
            files.get(`${directory}initial.html`) ??
            (typeof bloc.defaultExample === "string" ? examples.get(bloc.defaultExample) : undefined);
        if (!initial?.trim()) {
            issue(
                path,
                "bloc.initial_missing",
                "An explicit valid initial document or resolvable defaultExample is required",
            );
            continue;
        }
        if (!files.has(`${directory}initial.html`)) {
            files.set(`${directory}initial.html`, initial);
        }
        if (bloc.catalogue !== "hidden" && !files.has(`${directory}presentation.html`)) {
            files.set(`${directory}presentation.html`, initial);
            issue(
                path,
                "bloc.presentation_seeded",
                "Presentation was seeded from insertion content and should be expanded into usage documentation",
                "warning",
            );
        }
        const mapping = mappings[bloc.id];
        const categories = bloc.categories;
        if (mapping) {
            bloc.category = mapping.category;
            if (mapping.subcategory !== undefined) {
                bloc.subcategory = mapping.subcategory;
            }
            if (mapping.tags !== undefined) {
                bloc.tags = [...mapping.tags];
            }
        } else if (
            bloc.category === undefined &&
            Array.isArray(categories) &&
            categories.length === 1 &&
            typeof categories[0] === "string"
        ) {
            bloc.category = categories[0];
        } else if (bloc.category === undefined) {
            issue(
                path,
                "bloc.category_mapping_required",
                "Multiple or missing memberships require an explicit category/subcategory/tags mapping",
            );
        }
        delete bloc.categories;
        delete bloc.examples;
        delete bloc.defaultExample;
        files.set(path, JSON.stringify(bloc));
    }
    for (const id of Object.keys(mappings)) {
        if (!known.has(id)) {
            issue("definition.json", "bloc.mapping_unknown", `Classification mapping references unknown Bloc ${id}`);
        }
    }
    root.protocol = "ulvia-collection/v2";
    files.set("definition.json", JSON.stringify(root));
    let result: string | undefined;
    if (!errors) {
        try {
            result = canonicalSourceSnapshot(
                parseSourceSnapshot(
                    JSON.stringify({ ...source, files: [...files].map(([path, content]) => ({ path, content })) }),
                ),
            );
        } catch {
            issue("definition.json", "source.limit", "Converted sources exceed source snapshot bounds");
        }
    }
    return {
        valid: errors === 0,
        changed: true,
        needsNewVersion: true,
        ...(result === undefined ? {} : { sourceJson: result }),
        diagnostics,
        omittedDiagnostics,
    };
}
function isBlocDefinition(path: string, files: ReadonlyMap<string, string>): boolean {
    if (!path.startsWith("blocs/") || !path.endsWith("/definition.json")) {
        return false;
    }
    let parent = path.slice(0, -"/definition.json".length);
    while (parent.includes("/")) {
        parent = parent.slice(0, parent.lastIndexOf("/"));
        if (files.has(`${parent}/definition.json`)) {
            return false;
        }
    }
    return true;
}
function json(content: string): Record<string, unknown> {
    const value = parseStrictJson(content, 1048576, 64);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TypeError("Source definition must be an object");
    }
    return value as Record<string, unknown>;
}
