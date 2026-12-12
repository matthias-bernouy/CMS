import { expect, test } from "bun:test";
import { InMemoryContentRepository, getCmsEditorCatalogue } from "@bernouy/content";
import { withInstalledCollections } from "repository/collections/integration/content/installedRepository";
import { request, setup } from "./fixture";

test("admitted root defaults survive installation, insertion and presentation rendering without rewriting source", async () => {
    const { source, store, handler, path } = await setup((source) => {
        source.blocs = [source.blocs[0]];
        source.examples = source.examples.filter((example: { id: string }) => !example.id.includes("--page-default"));
        source.blocs[0].root = {
            accepts: ["div"],
            attributes: { "aria-label": { required: true } },
            defaults: { "aria-label": "Default panel label" },
        };
        return source;
    });
    const bloc = source.blocs[0];
    const installed = await store.readInstalled("site", source.collectionId);
    expect(installed!.collection.release.blocs[0]!.initialDocument!.html).not.toContain("aria-label");
    expect(installed!.collection.release.blocs[0]!.presentation!.html).not.toContain("aria-label");
    const repository = withInstalledCollections(new InMemoryContentRepository(), store, "site");
    const catalogue = await getCmsEditorCatalogue(repository);
    const entry = catalogue.items.find((item) => item.id === bloc.id)!;
    expect(JSON.parse(entry.authoringJson).initialDocument.html).toContain('aria-label="Default panel label"');
    const response = await handler(request(path("presentations", bloc.id)));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('aria-label="Default panel label"');
    expect(await store.readInstalled("site", source.collectionId)).toEqual(installed);
});
