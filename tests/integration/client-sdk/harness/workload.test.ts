import { expect, test } from "bun:test";
import { seedPages, cleanupPages, preservedPageFields } from "../../../../infra/client-agent/fixture/workload";
import type { Page } from "../../../../infra/client-agent/fixture/workload";
import type { Session } from "../../../../infra/client-agent/fixture/session";

function fixture() {
    const pages = new Map<string, Page>();
    const calls: { capability: string; input: Record<string, any> }[] = [];
    const session = {
        client: {
            call: async (_contract: string, capability: string, input: Record<string, any>) => {
                calls.push({ capability, input });
                if (capability === "pages.create") {
                    const page = {
                        ...input,
                        id: String(pages.size),
                        revision: 1,
                        description: "",
                        visible: false,
                    } as Page;
                    pages.set(page.id, page);
                    return page;
                }
                if (capability === "pages.list") {
                    const all = [...pages.values()].filter((page) => page.path.startsWith(`/${input.query}/`));
                    const offset = Number(input.cursor ?? 0);
                    return {
                        items: all.slice(offset, offset + input.limit),
                        nextCursor: offset + input.limit < all.length ? String(offset + input.limit) : null,
                    };
                }
                const page = pages.get(input.id)!;
                if (capability === "pages.get") {
                    return page;
                }
                if (capability === "pages.delete" && input.expectedRevision === page.revision) {
                    pages.delete(page.id);
                    return null;
                }
                throw new Error("Invalid fixture call");
            },
        },
    } as unknown as Session;
    return { session, calls, pages };
}
test("scaled workloads seed exact data and cleanup drains bounded lists before any delete", async () => {
    const f = fixture();
    await seedPages(f.session, "read", "sentinel");
    const pages = await seedPages(f.session, "aggregate", "scaled", 250);
    expect(pages).toHaveLength(250);
    expect(pages.filter((page) => page.title.includes(" Red "))).toHaveLength(125);
    expect(new Set(pages.map((page) => page.id)).size).toBe(250);
    f.calls.length = 0;
    await cleanupPages(f.session, "scaled");
    expect(f.pages.size).toBe(1);
    expect([...f.pages.values()][0]!.path).toBe("/sentinel/0");
    expect(f.calls.filter((call) => call.capability === "pages.list")).toHaveLength(3);
    expect(f.calls.filter((call) => call.capability === "pages.get")).toHaveLength(250);
    expect(f.calls.filter((call) => call.capability === "pages.delete")).toHaveLength(250);
    expect(f.calls.findIndex((call) => call.capability === "pages.delete")).toBe(4);
});
test("invalid sizes and hostile or repeating list pages cannot cause partial cleanup", async () => {
    const f = fixture();
    for (const count of [0, -1, 1001, 1.5, Number.NaN]) {
        await expect(seedPages(f.session, "aggregate", "invalid", count)).rejects.toThrow();
    }
    await expect(seedPages(f.session, "read", "invalid", 2)).rejects.toThrow();
    await expect(seedPages(f.session, "bulk", "invalid", 101)).rejects.toThrow();
    expect(f.calls).toHaveLength(0);
    let deletes = 0;
    const hostile = {
        client: {
            call: async (_contract: string, capability: string) => {
                if (capability === "pages.delete") {
                    deletes++;
                }
                return { items: [{ id: "outside", path: "/another-site/0" }], nextCursor: null };
            },
        },
    } as unknown as Session;
    await expect(cleanupPages(hostile, "task")).rejects.toThrow("outside");
    const repeated = {
        client: {
            call: async (_contract: string, capability: string) => {
                if (capability === "pages.delete") {
                    deletes++;
                }
                return { items: [{ id: "page", path: "/task/0" }], nextCursor: "same" };
            },
        },
    } as unknown as Session;
    await expect(cleanupPages(repeated, "task")).rejects.toThrow("repeated");
    expect(deletes).toBe(0);
});

test("preservation covers localized SEO, routes and other runtime fields, not just title and content", () => {
    const original = {
        id: "page",
        path: "/one",
        title: "One",
        description: "before",
        content: "content",
        revision: 1,
        visible: false,
        seoEntries: [{ language: "fr", description: "seo" }],
        routes: [{ path: "/one" }],
        tags: ["retained"],
    };
    expect(preservedPageFields(original, { ...original, description: "after", revision: 2 })).toBe(true);
    expect(
        preservedPageFields(original, { ...original, seoEntries: [{ language: "fr", description: "changed" }] }),
    ).toBe(false);
    const changedTags = { ...original, tags: [] };
    expect(preservedPageFields(original, changedTags)).toBe(false);
});

test("seeding snapshots the full read contract rather than a narrower creation receipt", async () => {
    const created = {
        id: "one",
        path: "/canonical/0",
        title: "One",
        description: "",
        content: "content",
        revision: 1,
        visible: false,
    };
    const full = {
        ...created,
        routes: [{ language: "fr", path: created.path, primary: true }],
        seoEntries: [{ language: "fr", title: "", description: "" }],
    };
    const session = {
        client: {
            call: async (_contract: string, capability: string) => (capability === "pages.create" ? created : full),
        },
    } as unknown as Session;
    const pages = await seedPages(session, "read", "canonical");
    expect(pages).toEqual([full]);
    expect(preservedPageFields(pages[0]!, full)).toBe(true);
    expect(preservedPageFields(pages[0]!, { ...full, description: "reviewed", revision: 2 })).toBe(true);
});
