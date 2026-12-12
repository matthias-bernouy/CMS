import { exampleCollection } from "../examples/fixture";
import { collectionFixture } from "../examples/buildFixture";
import { parseCollectionRelease } from "repository/collections/core/parsing/parseCollectionRelease";
import { collectionDocument, textDefinition } from "../../fixtures";

export const example = {
    id: "overview",
    label: "page.overview.name",
    description: "page.overview.name",
    previews: [{ id: "desktop", frame: { width: 800, height: 600 } }],
    document: {
        html: '<div cms-bloc="atlas-dofficial--atlas--panel"></div>',
    },
} as const;

export { collectionFixture, collectionDocument, parseCollectionRelease, textDefinition };

export function currentCollection() {
    const source = exampleCollection();
    source.protocol = "ulvia-collection/v2";
    source.blocs = source.blocs.map((bloc: Record<string, unknown>) => {
        const { categories, examples: _examples, defaultExample, ...definition } = bloc;
        return {
            ...definition,
            category: (categories as string[])[0],
            subcategory: (categories as string[])[1],
            tags: ["category.layout"],
            initialDocument: source.examples.find((example: { id: string }) => example.id === defaultExample).document,
            presentation: { html: `<h1 cms-bloc="atlas-dofficial--atlas--panel" />` },
        };
    });
    for (const bloc of source.blocs) {
        bloc.presentation = {
            html: '<div cms-bloc="atlas-dofficial--atlas--panel"><p slot="body">A usage explanation.</p></div><div cms-bloc="atlas-dofficial--atlas--panel"><p slot="body">Another variant.</p></div>',
        };
    }
    return source;
}
