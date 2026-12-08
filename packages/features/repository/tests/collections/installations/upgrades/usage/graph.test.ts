import { expect, test } from "bun:test";
import { inventoryFromSnapshot } from "repository/collections/installations/upgrades/usage/inventory";
import { blocId, graphSnapshot } from "./fixture";

test.each([
    [18, 3],
    [64, 90],
    [128, 90],
])("%s shared descendants across %s Pages produce one runtime Bloc per Page", async (size, pages) => {
    const snapshot = await graphSnapshot(size, pages);
    const inventory = inventoryFromSnapshot("site", snapshot, []);
    expect(inventory.complete).toBe(true);
    const runtime = inventory.references.filter((reference) => reference.scope === "runtime");
    expect(runtime.filter((ref) => ref.type === "resource" && ref.kind === "bloc")).toHaveLength(size * pages);
    expect(runtime.filter((ref) => ref.type === "capability")).toHaveLength(size * pages);
    for (const page of snapshot.pages) {
        expect(runtime.filter((ref) => ref.location.startsWith(`page:${page.id}:${page.path}/`))).toHaveLength(
            2 * size,
        );
    }
    expect(inventoryFromSnapshot("site", snapshot, []).digest).toBe(inventory.digest);
});

test("repeated instances retain their different settings, texts and direct capabilities", async () => {
    const snapshot = await graphSnapshot(3);
    snapshot.pages[0]!.content =
        `<div cms-bloc="${blocId(0)}" cms-query="ulvia/catalog:first as a">{{ cms.i18n.atlas.official/atlas.first }}</div>
        <div cms-bloc="${blocId(0)}" cms-query="ulvia/catalog:second as b">{{ cms.i18n.atlas.official/atlas.second }}</div>`;
    const inventory = inventoryFromSnapshot("site", snapshot, []);
    expect(inventory.complete).toBe(true);
    const runtime = inventory.references.filter((reference) => reference.scope === "runtime");
    for (const id of ["first", "second"]) {
        expect(runtime).toContainEqual(expect.objectContaining({ type: "resource", kind: "text", id }));
        expect(runtime).toContainEqual(expect.objectContaining({ type: "capability", capabilityId: id }));
    }
    expect(runtime.filter((ref) => ref.type === "resource" && ref.kind === "bloc")).toHaveLength(3);
});

test("deep dependency chains use bounded iterative traversal instead of the JavaScript stack", async () => {
    const snapshot = await graphSnapshot(2);
    const release = snapshot.installed.collections[0]!.release;
    const template = release.blocs[0]!;
    const size = 3000;
    snapshot.installed.collections[0] = {
        ...snapshot.installed.collections[0]!,
        release: {
            ...release,
            blocs: Array.from({ length: size }, (_, index) => ({
                ...template,
                id: blocId(index),
                markup: "<section></section>",
                uses: index + 1 < size ? [blocId(index + 1)] : [],
                requires: [],
            })),
        },
    };
    const inventory = inventoryFromSnapshot("site", snapshot, []);
    expect(inventory.complete).toBe(true);
    expect(inventory.references.filter((ref) => ref.scope === "runtime" && ref.type === "resource")).toHaveLength(size);
    expect(inventory.references.every((ref) => ref.location.length <= 4096)).toBe(true);
});

test("target settings win over historical fallback metadata and every occurrence is inspected", async () => {
    const snapshot = await graphSnapshot(1);
    const installed = snapshot.installed.collections[0]!;
    const setting = (id: string) => ({
        id,
        label: "setting.label",
        type: "string" as const,
        default: "quiet",
        maxLength: 16,
        control: { kind: "text" as const },
    });
    const withSettings = (ids: string[]) => ({
        ...installed.release,
        blocs: installed.release.blocs.map((bloc) => ({
            ...bloc,
            kind: "component" as const,
            settings: ids.map(setting),
        })),
    });
    snapshot.installed.collections[0] = { ...installed, release: withSettings(["tone", "accent"]) };
    snapshot.pages[0]!.content =
        `<div cms-bloc="${blocId(0)}" tone="warm"></div><div cms-bloc="${blocId(0)}" accent="blue" obsolete="yes"></div>`;
    const inventory = inventoryFromSnapshot("site", snapshot, [], [withSettings(["obsolete"])]);
    const settings = inventory.references.filter(
        (ref) => ref.scope === "runtime" && ref.type === "resource" && ref.kind === "setting",
    );
    expect(settings.map((ref) => ref.type === "resource" && ref.id).sort()).toEqual([
        `${blocId(0)}/accent`,
        `${blocId(0)}/tone`,
    ]);
});

test("the same Bloc is inventoried independently in draft and published Page contexts", async () => {
    const snapshot = await graphSnapshot(2);
    snapshot.pages.push({ ...snapshot.pages[0]!, visible: false });
    const inventory = inventoryFromSnapshot("site", snapshot, []);
    expect(inventory.complete).toBe(true);
    const references = inventory.references.filter(
        (ref) => ref.scope === "runtime" && ref.type === "resource" && ref.kind === "bloc",
    );
    expect(references).toHaveLength(4);
    expect(references.filter((ref) => ref.location.includes("/draft"))).toHaveLength(2);
    expect(references.filter((ref) => ref.location.includes("/published"))).toHaveLength(2);
});
