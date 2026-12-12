import { expect, test } from "bun:test";
import { contentTransport } from "../transport";

function installed() {
    return {
        revision: 7,
        collection: {
            digest: `sha256:${"a".repeat(64)}`,
            release: {
                locale: "en",
                translations: {
                    en: {
                        title: "Panel",
                        description: "Presentation",
                        category: "Content",
                        other: "Content",
                        tag: "Reusable",
                    },
                },
                blocs: [
                    {
                        id: "proof--ui--panel",
                        kind: "component",
                        catalogue: "listed",
                        label: "title",
                        description: "description",
                        category: "category",
                        subcategory: "other",
                        tags: ["tag"],
                        presentation: { html: "<div></div>" },
                    },
                    { id: "proof--ui--hidden", catalogue: "hidden" },
                ],
            },
        },
    };
}
test("ordinary CMS document APIs expose stable taxonomy and iframe paths with one bounded installed read", async () => {
    let reads = 0;
    const { call } = await contentTransport({
        collections: {
            readInstalled: async (site: string, collection: string) => {
                expect(site).toBe("default");
                reads++;
                return collection === "proof/ui" ? installed() : null;
            },
        },
    } as never);
    const catalogue = await call("blocs.catalogue", { collectionId: "proof/ui", locale: "en", offset: 0, limit: 1 });
    expect(catalogue.status).toBe(200);
    const result = await catalogue.json();
    expect(result.items[0].category).toEqual({ key: "category", label: "Content" });
    expect(result.items[0].subcategory).toEqual({ key: "other", label: "Content" });
    expect(result.items[0].tags).toEqual([{ key: "tag", label: "Reusable" }]);
    expect(result.total).toBe(1);
    const response = await call("presentations.get", {
        collectionId: "proof/ui",
        blocId: "proof--ui--panel",
        locale: "en",
        themeMode: "dark",
    });
    expect(response.status).toBe(200);
    const presentation = await response.json();
    expect(presentation.releaseDigest).toBe(`sha256:${"a".repeat(64)}`);
    expect(presentation.renderPath).toContain("/en/dark/presentations/");
    expect(reads).toBe(2);
    expect(
        (await call("blocs.catalogue", { collectionId: "proof/ui", locale: "en", offset: 1, limit: 1 })).status,
    ).toBe(200);
    expect((await call("presentations.get", { collectionId: "foreign/ui", blocId: "proof--ui--panel" })).status).toBe(
        404,
    );
});

test("document APIs refuse anonymous, foreign instance and invalid inputs before reading business state", async () => {
    let reads = 0;
    const { call } = await contentTransport({
        collections: {
            readInstalled: async () => {
                reads++;
                return installed();
            },
        },
    } as never);
    const input = { collectionId: "proof/ui", blocId: "proof--ui--panel" };
    expect((await call("presentations.get", input, { claims: { actorKind: "anonymous" } })).status).toBe(403);
    expect((await call("presentations.get", input, { claims: { instanceId: "foreign" } })).status).toBe(401);
    expect((await call("presentations.get", { ...input, locale: "invalid_locale" })).status).toBe(422);
    expect((await call("blocs.catalogue", { collectionId: "proof/ui", locale: "en", limit: 101 })).status).toBe(400);
    expect(reads).toBe(0);
});

test("document APIs preserve the full admitted Bloc identity without truncating iframe filenames", async () => {
    const source = installed();
    const id = "proof--ui--" + "x".repeat(501);
    source.collection.release.blocs[0]!.id = id;
    const { call } = await contentTransport({ collections: { readInstalled: async () => source } } as never);
    const presentation = await call("presentations.get", { collectionId: "proof/ui", blocId: id });
    expect(presentation.status).toBe(200);
    const result = await presentation.json();
    expect(result.blocId).toBe(id);
    expect(result.renderPath.split("/").at(-1).length).toBeLessThan(255);
    const catalogue = await call("blocs.catalogue", { collectionId: "proof/ui", locale: "en" });
    expect(catalogue.status).toBe(200);
    expect((await catalogue.json()).items[0].id).toBe(id);
});
