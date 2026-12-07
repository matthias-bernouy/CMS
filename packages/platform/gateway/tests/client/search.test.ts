import { expect, test } from "bun:test";
import { searchCatalogue } from "@bernouy/cms-gateway/client";
const entries = [
    "ulvia/cms.content pages.get Retrieve a Page",
    "ulvia/cms.content pages.update Edit a Page",
    "ulvia/cms.installations documentation.search Find selected-release guides",
    "ulvia/cms.content pages.list List Pages",
];
test("capability search handles dotted identities, inflection and natural word order", () => {
    expect(searchCatalogue(entries, "get pages", String)[0]).toBe(entries[0]);
    expect(searchCatalogue(entries, "please read a page", String)[0]).toBe(entries[0]);
    expect(searchCatalogue(entries, "pages.update", String)[0]).toBe(entries[1]);
    expect(searchCatalogue(entries, "search docs", String)[0]).toBe(entries[2]);
    expect(searchCatalogue(entries, "docs", String)).toEqual([entries[2]]);
    expect(searchCatalogue(entries, "unrelatedxyz", String)).toEqual([]);
    expect(searchCatalogue(entries, undefined, String)).toEqual(entries);
    expect(searchCatalogue(entries, "the tools", String)).toEqual([]);
});
test("search rejects unbounded inputs and preserves stable ties", () => {
    expect(() => searchCatalogue(entries, "x".repeat(2049), String)).toThrow(RangeError);
    expect(() => searchCatalogue(Array(4097).fill("page"), "page", String)).toThrow(RangeError);
    expect(searchCatalogue(entries, "page", String)).toEqual([entries[0], entries[1], entries[3]]);
});

test("capability identities outrank shared guide footers and generic read instructions", () => {
    const items = [
        { id: "examples.get", text: "Read a generic example that can become Page content" },
        { id: "pages.capture", text: "Capture a Page. Related documentation: read a Page first" },
        { id: "pages.delete", text: "Delete a Page. Read a Page first" },
        { id: "pages.list", text: "List Pages and retrieve their titles" },
        { id: "pages.get", text: "Read one Page including editor source" },
    ];
    const search = (query: string) =>
        searchCatalogue(
            items,
            query,
            (item) => item.text,
            (item) => [item.id],
        );
    expect(search("pages.get")[0]!.id).toBe("pages.get");
    expect(search("read page by id get page title")[0]!.id).toBe("pages.get");
    expect(search("list page titles")[0]!.id).toBe("pages.list");
    expect(search("pages.delete")[0]!.id).toBe("pages.delete");
});
