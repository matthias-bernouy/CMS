import { expect, test } from "bun:test";
import { UlviaClient } from "@bernouy/ulvia-client";
test("compact search bounds disclosed detail and retains cursor and access to complete definitions", async () => {
    const urls: URL[] = [];
    const item = {
        contractId: "example/content",
        id: "pages.get",
        description: "x".repeat(10000),
        docs: [{ path: "large-guide.md" }],
        definitionJson: '{"input":{"type":"object"}}',
    };
    const client = new UlviaClient({
        origin: "https://site.test",
        token: () => `pat_${"a".repeat(43)}`,
        fetch: async (url) => {
            urls.push(new URL(String(url)));
            return Response.json({ items: [item], nextCursor: "next", catalogueDigest: "sha256:test" });
        },
    });
    const found = await client.search("page");
    expect(urls[0]!.searchParams.get("limit")).toBe("5");
    expect(found.nextCursor).toBe("next");
    expect(found.items[0]!.description.length).toBe(240);
    expect(found.items[0]!.descriptionTruncated).toBe(true);
    expect(JSON.stringify(found).length).toBeLessThan(450);
    await client.search("page", { cursor: found.nextCursor! });
    expect(urls[1]!.searchParams.get("cursor")).toBe("next");
    expect(await client.describe("example/content", "pages.get")).toEqual(item);
});

test("combined search requests input signatures with a smaller default and preserves omission markers", async () => {
    const urls: URL[] = [];
    const client = new UlviaClient({
        origin: "https://site.test",
        token: () => `pat_${"a".repeat(43)}`,
        fetch: async (url) => {
            urls.push(new URL(String(url)));
            return Response.json({
                items: [
                    {
                        contractId: "example/content",
                        id: "get",
                        description: "Read",
                        input: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
                    },
                    { contractId: "example/content", id: "large", description: "Large", inputSchemaOmitted: true },
                ],
                nextCursor: null,
            });
        },
    });
    const page = await client.search("read", { includeInput: true });
    expect(urls[0]!.searchParams.get("includeInput")).toBe("true");
    expect(urls[0]!.searchParams.get("limit")).toBe("3");
    expect(page.items[0]?.input?.required).toEqual(["id"]);
    expect(page.items[1]?.inputSchemaOmitted).toBe(true);
});

test("rich discovery exposes result shape and effect rather than inviting guesses about result fields", async () => {
    const outputShape = {
        type: "object",
        properties: {
            items: {
                type: "array",
                items: { type: "object", properties: { visibility: { type: "string", enum: ["private", "public"] } } },
            },
        },
    };
    const client = new UlviaClient({
        origin: "https://site.test",
        token: () => `pat_${"a".repeat(43)}`,
        fetch: async () =>
            Response.json({
                items: [
                    {
                        contractId: "example/files",
                        id: "workspace.get",
                        description: "List",
                        behavior: { effect: "query", execution: "sync" },
                        outputShape,
                    },
                ],
                nextCursor: null,
            }),
    });
    expect((await client.search("files", { includeInput: true })).items[0]).toMatchObject({
        outputShape,
        behavior: { effect: "query" },
    });
});
