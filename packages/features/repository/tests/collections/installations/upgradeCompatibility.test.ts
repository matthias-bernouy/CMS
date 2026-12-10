import { reviewedUpgrade } from "./upgrades/reviewed";
import { collectionFixture } from "../admission/examples/buildFixture";
import { expect, test } from "bun:test";
import {
    assertCompatibleCollectionUpgrade,
    collectionUpgradeBreakingResources,
} from "repository/collections/installations/core/upgradeCompatibility";
import { CollectionStore } from "repository/collections/installations/core/CollectionStore";
import { MemoryCollectionStorage } from "repository/collections/installations/default-implementation/memory/MemoryCollectionStorage";
import type { CollectionRelease } from "repository/collections/interfaces/CollectionRelease";
import { collectionDocument } from "../fixtures";

function release(version: string) {
    return {
        ...collectionDocument({
            "theme.category.colors.label": "Colors",
            "theme.label": "Atlas",
            "theme.token.accent.label": "Accent",
            "theme.token.surface.label": "Surface",
        }),
        version,
        theme: {
            label: "theme.label",
            categories: [
                {
                    id: "colors",
                    label: "theme.category.colors.label",
                    entries: [
                        {
                            id: "accent",
                            label: "theme.token.accent.label",
                            type: "color",
                            defaults: { light: "#123456" },
                        },
                    ],
                },
            ],
        },
    };
}

function actionText() {
    return {
        id: "submit",
        label: "text.label.submit",
        category: "text.category.content",
        group: "text.group.general",
        values: { en: "Submit", "en-US": "Submit" },
    };
}

test("upgrades preserve existing slot contracts and theme token types", async () => {
    const store = new CollectionStore(new MemoryCollectionStorage());
    const initial = await store.importRelease(collectionFixture(release("1.0.0")));
    await store.install("site", initial.digest, 0, "local");

    const changedSlot = release("1.1.0");
    ((changedSlot.blocs as Record<string, unknown>[])[0]!.slots as Record<string, unknown>).body = {
        accepts: [{ kind: "native-content", profile: "prose" }],
        max: 1,
    };
    ((changedSlot.blocs as Record<string, unknown>[])[1]!.slots as Record<string, unknown>).main = {
        accepts: [{ kind: "native-content", profile: "prose" }],
        max: 1,
    };
    const withChangedSlot = await store.importRelease(collectionFixture(changedSlot));
    await expect(reviewedUpgrade(store, "site", withChangedSlot.digest, 1, "local")).rejects.toThrow(
        "new resource identity",
    );

    const changedToken = release("1.2.0");
    changedToken.theme.categories[0]!.entries[0]!.type = "value";
    const withChangedToken = await store.importRelease(collectionFixture(changedToken));
    await expect(reviewedUpgrade(store, "site", withChangedToken.digest, 1, "local")).rejects.toThrow(
        "new resource identity",
    );

    const compatible = release("1.3.0");
    compatible.theme.categories[0]!.entries[0]!.defaults.light = "#654321";
    compatible.theme.categories[0]!.entries.push({
        id: "surface",
        label: "theme.token.surface.label",
        type: "color",
        defaults: { light: "#ffffff" },
    });
    const admitted = await store.importRelease(collectionFixture(compatible));
    await expect(reviewedUpgrade(store, "site", admitted.digest, 1, "local")).resolves.toMatchObject({ revision: 2 });
});

test("asset profiles may expand but cannot remove an existing rendering guarantee", () => {
    const previous = release("1.0.0");
    previous.assets = [
        {
            id: "icons/check.svg",
            mediaType: "image/svg+xml",
            byteLength: 1,
            digest: `sha256:${"0".repeat(64)}`,
        },
    ];
    const expanded = structuredClone(previous);
    expanded.version = "1.1.0";
    expanded.assets[0]!.profiles = ["inline-svg"];

    expect(() =>
        assertCompatibleCollectionUpgrade(
            previous as unknown as CollectionRelease,
            expanded as unknown as CollectionRelease,
        ),
    ).not.toThrow();
    expect(
        collectionUpgradeBreakingResources(
            expanded as unknown as CollectionRelease,
            previous as unknown as CollectionRelease,
        ),
    ).toEqual([
        {
            kind: "asset",
            id: "icons/check.svg",
            reason: "asset icons/check.svg was removed or changed",
        },
    ]);
});

test("collection admission rejects obsolete resource generation fields", async () => {
    const source = release("2.0.0");
    (source.blocs as Record<string, unknown>[])[0]!.generation = 2;
    const store = new CollectionStore(new MemoryCollectionStorage());
    await expect(store.importRelease(collectionFixture(source))).rejects.toThrow('unknown property "generation"');
});

test("upgrades preserve managed native element choices", async () => {
    const managedRelease = (version: string, accepts: string[], root: string) => {
        const source = release(version);
        source.texts = [actionText()];
        source.blocs = [
            {
                description: "bloc.panel.label",
                categories: ["bloc.panel.label"],

                kind: "component",
                id: "atlas-dofficial--atlas--action",
                label: "bloc.panel.label",
                root: { accepts: ["div"] },
                markup: "<slot></slot>",
                exampleContent: `<${root}>{{ cms.i18n.atlas.official/atlas.submit }}</${root}>`,
                uses: [],
                requires: [],
                slots: {
                    default: {
                        accepts: [{ kind: "native-element", accepts }],
                        min: 1,
                        max: 1,
                    },
                },
            },
        ];
        return source;
    };
    const store = new CollectionStore(new MemoryCollectionStorage());
    const initial = await store.importRelease(collectionFixture(managedRelease("1.0.0", ["button", "a"], "button")));
    await store.install("site", initial.digest, 0, "local");
    const changed = await store.importRelease(collectionFixture(managedRelease("1.1.0", ["button"], "button")));

    await expect(reviewedUpgrade(store, "site", changed.digest, 1, "local")).rejects.toThrow("new resource identity");
});

test("upgrades accept wider slot and managed native contracts", async () => {
    const initial = release("1.0.0");
    initial.texts = [actionText()];
    const panel = (initial.blocs as Record<string, unknown>[]).find(
        (bloc) => bloc.id === "atlas-dofficial--atlas--panel",
    )!;
    panel.defaultExample = undefined;
    panel.slots = { body: { accepts: [{ kind: "native-content", profile: "prose" }], min: 1, max: 1 } };
    (initial.blocs as Record<string, unknown>[])[1]!.slots = {
        main: { accepts: [{ kind: "native-content", profile: "prose" }], max: 1 },
    };
    const managed = {
        description: "bloc.panel.label",
        categories: ["bloc.panel.label"],

        kind: "component",
        id: "atlas-dofficial--atlas--action",
        label: "bloc.panel.label",
        root: { accepts: ["div"] },
        markup: "<slot></slot>",
        exampleContent: "<button>{{ cms.i18n.atlas.official/atlas.submit }}</button>",
        uses: [],
        requires: [],
        slots: {
            default: {
                accepts: [{ kind: "native-element", accepts: ["button"] }],
                min: 1,
                max: 1,
            },
        },
    };
    initial.blocs = [...initial.blocs, managed];
    const store = new CollectionStore(new MemoryCollectionStorage());
    const first = await store.importRelease(collectionFixture(initial));
    await store.install("site", first.digest, 0, "local");

    const next = structuredClone(initial);
    next.version = "1.1.0";
    const nextPanel = (next.blocs as Record<string, unknown>[]).find(
        (bloc) => bloc.id === "atlas-dofficial--atlas--panel",
    )!;
    nextPanel.slots = { body: { accepts: [{ kind: "native-content", profile: "prose" }], min: 0, max: 2 } };
    const nextManaged = (next.blocs as Record<string, unknown>[]).find(
        (bloc) => bloc.id === "atlas-dofficial--atlas--action",
    )!;
    nextManaged.slots = {
        default: {
            accepts: [{ kind: "native-element", accepts: ["button", "a"] }],
            min: 1,
            max: 1,
        },
    };
    const admitted = await store.importRelease(collectionFixture(next));

    await expect(reviewedUpgrade(store, "site", admitted.digest, 1, "local")).resolves.toMatchObject({ revision: 2 });
});

test("upgrades allow setting presentation changes while preserving the stored value contract", async () => {
    const initial = release("1.0.0");
    for (const messages of Object.values(initial.translations)) {
        messages["setting.tone.label"] = "Tone";
        messages["setting.tone.help"] = "Choose a tone";
        messages["setting.compact.label"] = "Compact";
    }
    const panel = (initial.blocs as Record<string, unknown>[]).find(
        (bloc) => bloc.id === "atlas-dofficial--atlas--panel",
    )!;
    panel.settings = [
        {
            id: "tone",
            label: "setting.tone.label",
            help: "setting.tone.help",
            type: "string",
            default: "quiet",
            maxLength: 16,
            control: { kind: "text" },
        },
        {
            id: "compact",
            label: "setting.compact.label",
            type: "boolean",
            default: false,
            control: { kind: "toggle" },
        },
    ];
    const store = new CollectionStore(new MemoryCollectionStorage());
    const first = await store.importRelease(collectionFixture(initial));
    await store.install("site", first.digest, 0, "local");

    const next = structuredClone(initial);
    next.version = "1.1.0";
    for (const messages of Object.values(next.translations)) {
        messages["setting.tone.help"] = "Updated author guidance";
        messages["setting.layout.label"] = "Layout";
    }
    const nextPanel = (next.blocs as Record<string, unknown>[]).find(
        (bloc) => bloc.id === "atlas-dofficial--atlas--panel",
    )!;
    nextPanel.settings = [
        nextPanel.settings[1],
        { ...nextPanel.settings[0], default: "calm", maxLength: 32 },
        {
            id: "layout",
            label: "setting.layout.label",
            type: "string",
            default: "stack",
            control: { kind: "text" },
        },
    ];
    const admitted = await store.importRelease(collectionFixture(next));

    await expect(reviewedUpgrade(store, "site", admitted.digest, 1, "local")).resolves.toMatchObject({ revision: 2 });
});
