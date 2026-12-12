import { expect, test } from "bun:test";
import { InMemoryContentRepository, getCmsEditorCatalogue } from "@bernouy/content";
import { withInstalledCollections } from "repository/collections/integration/content/installedRepository";
import { setup } from "./fixture";

test("editor insertion retains collection-scoped taxonomy keys independently of localized labels", async () => {
    const { store, source } = await setup();
    const repository = withInstalledCollections(new InMemoryContentRepository(), store, "site");
    const catalogue = await getCmsEditorCatalogue(repository);
    const bloc = catalogue.items.find((item) => item.id === source.blocs[0].id)!;
    const metadata = JSON.parse(bloc.authoringJson);
    expect(metadata.taxonomy).toEqual({
        source: source.collectionId,
        category: "category.layout",
        subcategory: "category.content",
        tags: ["category.layout"],
    });
    expect(metadata.initialDocument.html).toContain('cms-bloc="' + source.blocs[0].id + '"');
    expect(metadata.initialDocument.html).not.toContain("Another variant");
    expect(bloc.group).toBe("Layout");
    const rendering = await repository.getBlocsList({ projection: "rendering" });
    expect(rendering.find((item) => item.id === bloc.id)!.taxonomy).toBeUndefined();
});
