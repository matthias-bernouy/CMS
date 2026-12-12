import { describe, expect, test } from "bun:test";
import { exampleCollection } from "../examples/fixture";
import { verifyCollectionPublicationEvolution } from "repository/collections/core/admission/evolution";
import { currentCollection } from "./fixture";
import { parseCollectionRelease } from "../../../../src/collections/core/parsing/parseCollectionRelease";
import { admitCollectionRelease } from "@bernouy/repository/collections";

describe("collection v2 Bloc documents and taxonomy", () => {
    test("admits independent initial, presentation and multi-root usage documents", () => {
        const release = parseCollectionRelease(currentCollection());
        expect(release.blocs[0]!.category).toBe("category.layout");
        expect(release.blocs[0]!.initialDocument!.html).toContain("greeting");
        expect(release.blocs[0]!.defaultExample).toBeUndefined();
        expect(release.blocs[0]!.presentation!.html).toContain("Another variant");
    });

    test("requires an initial document even for hidden contextual blocs", () => {
        const source = currentCollection();
        source.blocs[0].catalogue = "hidden";
        delete source.blocs[0].initialDocument;
        expect(() => parseCollectionRelease(source)).toThrow("initialDocument");
    });

    test("requires a presentation only for listed blocs", () => {
        const source = currentCollection();
        delete source.blocs[0].presentation;
        expect(() => parseCollectionRelease(source)).toThrow("presentation");
        source.blocs[0].catalogue = "hidden";
        expect(() => parseCollectionRelease(source)).not.toThrow();
    });

    test("keeps matching-root validation on insertion only", () => {
        const source = currentCollection();
        source.blocs[0].initialDocument = source.blocs[0].presentation;
        expect(() => parseCollectionRelease(source)).toThrow("one root matching");
    });

    test("rejects legacy memberships and pointers in v2", () => {
        for (const [field, value] of [
            ["categories", ["category.layout"]],
            ["examples", ["assembled"]],
            ["defaultExample", "assembled"],
        ]) {
            const source = currentCollection();
            source.blocs[0][field as string] = value;
            expect(() => parseCollectionRelease(source)).toThrow("unknown property");
        }
    });

    test("validates category, subcategory and tag translations and unique tags", () => {
        for (const field of ["category", "subcategory", "tags"]) {
            const source = currentCollection();
            source.blocs[0][field] = field === "tags" ? ["missing"] : "missing";
            expect(() => parseCollectionRelease(source)).toThrow("missing default translation");
        }
        const source = currentCollection();
        source.blocs[0].tags = ["category.layout", "category.layout"];
        expect(() => parseCollectionRelease(source)).toThrow();
    });

    test("tags and subcategories are optional; documents are included in immutable identity", async () => {
        const source = currentCollection();
        delete source.blocs[0].tags;
        delete source.blocs[0].subcategory;
        const before = await admitCollectionRelease(source);
        source.blocs[0].presentation.html = source.blocs[0].presentation.html.replace(
            "Another variant",
            "Changed variant",
        );
        const after = await admitCollectionRelease(source);
        expect(before.digest).not.toBe(after.digest);
    });

    test("validates references inside every Bloc document", () => {
        for (const field of ["initialDocument", "presentation"]) {
            const source = currentCollection();
            source.blocs[0][field].html =
                '<div cms-bloc="atlas-dofficial--atlas--panel"><p slot="body">{{ cms.i18n.atlas.official/atlas.missing }}</p></div>';
            expect(() => parseCollectionRelease(source)).toThrow("unknown collection text");
        }
    });
});

test("v1 to v2 publication requires a major version while preserving existing runtime identities", async () => {
    const previous = parseCollectionRelease(exampleCollection());
    const source = currentCollection();
    source.version = "1.1.0";
    await expect(verifyCollectionPublicationEvolution(previous, parseCollectionRelease(source))).rejects.toThrow(
        "major publication",
    );
    source.version = "2.0.0";
    await verifyCollectionPublicationEvolution(previous, parseCollectionRelease(source));
    expect(previous.protocol).toBe("ulvia-collection/v1");
    expect(previous.blocs[0]!.defaultExample).toBeDefined();
});
