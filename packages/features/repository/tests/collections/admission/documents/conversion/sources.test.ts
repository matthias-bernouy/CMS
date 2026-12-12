import { expect, test } from "bun:test";
import { convertCollectionSourcesToV2 } from "repository/repository/sources/conversion/blocDocuments";
const id = "proof--ui--panel";
const initial = `<section cms-bloc="${id}"><p slot="body">Example</p></section>`;
function sources(extra: Record<string, unknown> = {}) {
    return {
        files: [
            {
                path: "definition.json",
                content: JSON.stringify({
                    protocol: "ulvia-collection/v1",
                    collectionId: "proof/ui",
                    version: "1.0.0",
                }),
            },
            {
                path: "blocs/content/panel/definition.json",
                content: JSON.stringify({
                    id,
                    categories: ["category.content"],
                    examples: ["panel"],
                    defaultExample: "panel",
                    ...extra,
                }),
            },
            { path: "examples/usage/panel/definition.json", content: JSON.stringify({ id: "panel" }) },
            { path: "examples/usage/panel/document.html", content: initial },
        ],
        assets: [
            {
                path: "assets/icon.svg",
                publisherId: "proof",
                collectionId: "proof/ui",
                version: "1.0.0",
                releaseDigest: `sha256:${"a".repeat(64)}`,
                assetId: "icon.svg",
            },
        ],
    };
}
function converted(result: ReturnType<typeof convertCollectionSourcesToV2>) {
    expect(result.valid).toBe(true);
    const source = JSON.parse(result.sourceJson!);
    return {
        source,
        files: new Map<string, string>(
            source.files.map((file: { path: string; content: string }) => [file.path, file.content]),
        ),
    };
}

test("conversion produces separate documents and keeps original examples, assets and source version", () => {
    const before = sources();
    const original = JSON.stringify(before);
    const result = convertCollectionSourcesToV2(original);
    const { source, files } = converted(result);
    expect(JSON.stringify(before)).toBe(original);
    expect(files.get("blocs/content/panel/initial.html")).toBe(initial);
    expect(files.get("blocs/content/panel/presentation.html")).toBe(initial);
    expect(files.get("examples/usage/panel/document.html")).toBe(initial);
    const bloc = JSON.parse(files.get("blocs/content/panel/definition.json")!);
    expect(bloc.category).toBe("category.content");
    expect(bloc.categories).toBeUndefined();
    expect(bloc.examples).toBeUndefined();
    expect(bloc.defaultExample).toBeUndefined();
    expect(source.assets).toEqual(before.assets);
    expect(JSON.parse(files.get("definition.json")!).version).toBe("1.0.0");
    expect(result.needsNewVersion).toBe(true);
    expect(result.diagnostics[0]!.code).toBe("bloc.presentation_seeded");
});

test("classification ambiguity refuses conversion until explicitly mapped", () => {
    const source = JSON.stringify(sources({ categories: ["category.layout", "category.content"] }));
    const refused = convertCollectionSourcesToV2(source);
    expect(refused.valid).toBe(false);
    expect(refused.sourceJson).toBeUndefined();
    expect(refused.diagnostics.some((issue) => issue.code === "bloc.category_mapping_required")).toBe(true);
    const { files } = converted(
        convertCollectionSourcesToV2(source, {
            [id]: { category: "category.layout", subcategory: "category.content", tags: ["tag.panel"] },
        }),
    );
    const bloc = JSON.parse(files.get("blocs/content/panel/definition.json")!);
    expect(bloc.subcategory).toBe("category.content");
    expect(bloc.tags).toEqual(["tag.panel"]);
});

test("missing defaults never generate an empty initial document, including hidden blocs", () => {
    for (const catalogue of ["listed", "hidden"]) {
        const result = convertCollectionSourcesToV2(JSON.stringify(sources({ catalogue, defaultExample: "missing" })));
        expect(result.valid).toBe(false);
        expect(result.sourceJson).toBeUndefined();
        expect(result.diagnostics.some((issue) => issue.code === "bloc.initial_missing")).toBe(true);
    }
});

test("handwritten documents survive conversion and a repeated v2 conversion is unchanged", () => {
    const source = sources();
    source.files.push(
        { path: "blocs/content/panel/initial.html", content: "Handwritten initial" },
        { path: "blocs/content/panel/presentation.html", content: "Handwritten presentation" },
    );
    const result = convertCollectionSourcesToV2(JSON.stringify(source));
    const { files } = converted(result);
    expect(files.get("blocs/content/panel/initial.html")).toBe("Handwritten initial");
    expect(files.get("blocs/content/panel/presentation.html")).toBe("Handwritten presentation");
    const repeated = convertCollectionSourcesToV2(result.sourceJson!);
    expect(repeated.changed).toBe(false);
    expect(repeated.sourceJson).toBe(result.sourceJson);
});

test("hidden blocs do not acquire a mandatory presentation and unknown mappings refuse", () => {
    const { files } = converted(convertCollectionSourcesToV2(JSON.stringify(sources({ catalogue: "hidden" }))));
    expect(files.has("blocs/content/panel/presentation.html")).toBe(false);
    expect(convertCollectionSourcesToV2(JSON.stringify(sources()), { missing: { category: "x" } }).valid).toBe(false);
});

test("conversion stops at the owning Bloc and preserves its external settings definition", () => {
    const source = sources();
    const path = "blocs/content/panel/settings/definition.json";
    const content = JSON.stringify([
        { id: "tone", label: "category.content", type: "string", default: "neutral", control: { kind: "text" } },
    ]);
    source.files.push({ path, content });
    const { files } = converted(convertCollectionSourcesToV2(JSON.stringify(source)));
    expect(files.get(path)).toBe(content);
    expect(files.get("blocs/content/panel/initial.html")).toBe(initial);
    expect(files.has("blocs/content/panel/settings/initial.html")).toBe(false);
});
