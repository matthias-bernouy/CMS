import { afterEach, expect, test } from "bun:test";
import { dirname, join, resolve } from "node:path";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { loadCollectionBlocs, prepareCollectionRelease } from "@bernouy/repository/collections/build";
import { loadCollectionTexts } from "@bernouy/repository/collections/build";

const temporaryDirectories: string[] = [];

afterEach(async () => {
    await Promise.all(
        temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
    );
});

test("text definitions and locale values merge recursively without path-derived identity", async () => {
    const root = await temporaryDirectory();
    await writeJson(join(root, "definitions", "storefront", "welcome.json"), [
        { id: "title", label: "text.title.label" },
    ]);
    await writeJson(join(root, "definitions", "support", "faq.json"), [
        { id: "question", label: "text.question.label" },
    ]);
    await writeJson(join(root, "locales", "en", "storefront", "welcome.json"), { title: "Welcome" });
    await writeJson(join(root, "locales", "en", "support", "faq.json"), { question: "Why?" });
    await writeJson(join(root, "locales", "fr", "storefront", "welcome.json"), { title: "Bienvenue" });

    expect(await loadCollectionTexts(root)).toEqual([
        { id: "question", label: "text.question.label", values: { en: "Why?" } },
        { id: "title", label: "text.title.label", values: { en: "Welcome", fr: "Bienvenue" } },
    ]);
});

test("text sources reject duplicate definitions, duplicate values and unknown IDs", async () => {
    const definitionsRoot = await temporaryDirectory();
    await writeJson(join(definitionsRoot, "definitions", "one.json"), [{ id: "title" }]);
    await writeJson(join(definitionsRoot, "definitions", "nested", "two.json"), [{ id: "title" }]);
    await mkdir(join(definitionsRoot, "locales"));
    await expect(loadCollectionTexts(definitionsRoot)).rejects.toThrow("is declared by both");

    const valuesRoot = await temporaryDirectory();
    await writeJson(join(valuesRoot, "definitions", "texts.json"), [{ id: "title" }]);
    await writeJson(join(valuesRoot, "locales", "en", "one.json"), { title: "One" });
    await writeJson(join(valuesRoot, "locales", "en", "nested", "two.json"), { title: "Two" });
    await expect(loadCollectionTexts(valuesRoot)).rejects.toThrow("is declared by both");

    const unknownRoot = await temporaryDirectory();
    await writeJson(join(unknownRoot, "definitions", "texts.json"), [{ id: "title" }]);
    await writeJson(join(unknownRoot, "locales", "en", "texts.json"), { unknown: "No" });
    await expect(loadCollectionTexts(unknownRoot)).rejects.toThrow("defines unknown text");
});

test("Bloc folders are discovered recursively while their IDs remain folder-owned", async () => {
    const root = await temporaryDirectory();
    await writeComposition(
        join(root, "content", "nested", "example-dofficial--example--welcome"),
        "example-dofficial--example--welcome",
    );
    await writeComposition(
        join(root, "layout", "example-dofficial--example--footer"),
        "example-dofficial--example--footer",
    );

    const blocs = (await loadCollectionBlocs(root, "Example")) as { id: string; markup: string }[];
    expect(blocs.map((bloc) => bloc.id)).toEqual([
        "example-dofficial--example--footer",
        "example-dofficial--example--welcome",
    ]);
    expect(blocs[1]!.markup).toBe("<p>example-dofficial--example--welcome</p>");
});

test("Bloc discovery rejects duplicate IDs and files in grouping directories", async () => {
    const duplicateRoot = await temporaryDirectory();
    await writeComposition(
        join(duplicateRoot, "one", "example-dofficial--example--card"),
        "example-dofficial--example--card",
    );
    await writeComposition(
        join(duplicateRoot, "two", "example-dofficial--example--card"),
        "example-dofficial--example--card",
    );
    await expect(loadCollectionBlocs(duplicateRoot, "Example")).rejects.toThrow("is declared by both");

    const orphanRoot = await temporaryDirectory();
    await Bun.write(join(orphanRoot, "README.md"), "orphan");
    await expect(loadCollectionBlocs(orphanRoot, "Example")).rejects.toThrow(
        "Bloc grouping directories may not contain files",
    );
});

test("component runtime modules stay inside the Bloc source boundary", async () => {
    const root = await temporaryDirectory();
    const componentRoot = join(root, "control", "example-dofficial--example--manager");
    await writeJson(join(componentRoot, "definition.json"), {
        description: "bloc.example-dofficial--example--manager.label",
        categories: ["bloc.example-dofficial--example--manager.label"],

        id: "example-dofficial--example--manager",
        kind: "component",
        label: "bloc.example-dofficial--example--manager.label",
        uses: [],
        requires: [],
        slots: {},
    });
    await Bun.write(join(componentRoot, "markup.html"), "<div></div>");
    await Bun.write(join(componentRoot, "style.css"), ":scope { display: block; }");
    await Bun.write(join(componentRoot, "runtime", "message.ts"), 'export const message = "modular-runtime";');
    await Bun.write(
        join(componentRoot, "bloc.ts"),
        `import { message } from "./runtime/message";
         export function mount(root) { root.dataset.message = message; }`,
    );

    const blocs = (await loadCollectionBlocs(root, "Example")) as { runtime: { viewJS: string } }[];
    expect(blocs[0]!.runtime.viewJS).toContain("modular-runtime");

    const compositionRoot = join(root, "content", "example-dofficial--example--composition");
    await writeComposition(compositionRoot, "example-dofficial--example--composition");
    await Bun.write(join(compositionRoot, "runtime", "invalid.ts"), "export {};");
    await expect(loadCollectionBlocs(root, "Example")).rejects.toThrow("cannot own behavior, styles or settings");
});

test("CSS-only components do not receive a synthetic JavaScript runtime", async () => {
    const root = await temporaryDirectory();
    const componentRoot = join(root, "content", "example-dofficial--example--card");
    await writeJson(join(componentRoot, "definition.json"), {
        description: "bloc.example-dofficial--example--card.label",
        categories: ["bloc.example-dofficial--example--card.label"],

        id: "example-dofficial--example--card",
        kind: "component",
        label: "bloc.example-dofficial--example--card.label",
        root: { accepts: ["div"] },
        uses: [],
        requires: [],
        slots: {},
    });
    await Bun.write(join(componentRoot, "markup.html"), "<div></div>");
    await Bun.write(join(componentRoot, "style.css"), ":scope { display: block; }");

    const [bloc] = (await loadCollectionBlocs(root, "Example")) as {
        style?: string;
        runtime?: { viewJS?: string };
    }[];
    expect(bloc?.style).toBe(":scope { display: block; }");
    expect(bloc?.runtime).toBeUndefined();
});

test("Bloc discovery follows the collection admission ceiling beyond the former 256 limit", async () => {
    const root = await temporaryDirectory();
    await Promise.all(
        Array.from({ length: 257 }, (_, index) => {
            const id = `example-dofficial--example--bloc-${index}`;
            return writeComposition(join(root, "catalogue", id), id);
        }),
    );
    expect(await loadCollectionBlocs(root, "Example")).toHaveLength(257);
});

test("collection sources reject obsolete migration directories", async () => {
    const root = await temporaryDirectory();
    const target = join(root, "smoke-kit");
    await cp(resolve(import.meta.dir, "../stack/fixtures/smoke-kit"), target, { recursive: true });
    await mkdir(join(target, "migrations"));
    await expect(prepareCollectionRelease(target)).rejects.toThrow("Unknown collection source directory");
});

async function writeComposition(root: string, id: string): Promise<void> {
    await writeJson(join(root, "definition.json"), {
        description: `bloc.${id}.label`,
        categories: [`bloc.${id}.label`],

        id,
        kind: "composition",
        label: `bloc.${id}.label`,
        uses: [],
        requires: [],
        slots: {},
    });
    await Bun.write(join(root, "markup.html"), `<p>${id}</p>`);
}

async function temporaryDirectory(): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), "ulvia-content-sources-"));
    temporaryDirectories.push(directory);
    return directory;
}

async function writeJson(path: string, value: unknown): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await Bun.write(path, JSON.stringify(value));
}
