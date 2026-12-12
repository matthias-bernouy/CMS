import { documentFileId, blocScriptPath } from "./paths";
import type { CollectionRelease } from "../../interfaces/CollectionRelease";
import type { CollectionExample } from "../../interfaces/CollectionExample";
import type { renderPageDocument } from "@bernouy/content/rendering";
import { generateThemeCss, defaultThemeSettings } from "@bernouy/content";
import type { CollectionExampleFrame } from "./render";
import { collectionThemeSource } from "../../integration/content/theme";
import { resolveCollectionTranslation } from "../../core/texts/translationCatalogue";
import { viewerAssets, VIEWER_CSS } from "./viewer";

/** Finalize one self-contained frame using shared immutable runtime and asset files. */
export async function finishExampleFrame(
    document: Document,
    rendered: Awaited<ReturnType<typeof renderPageDocument>>,
    release: CollectionRelease,
    releases: readonly CollectionRelease[],
    example: CollectionExample,
    preview: CollectionExample["previews"][number],
    files: Map<string, Blob>,
    byId: ReadonlyMap<string, CollectionRelease["blocs"][number]>,
    resolveAssets: (source: string) => Promise<string>,
    locale: string,
    themeMode: "light" | "dark",
    namespace: string,
): Promise<CollectionExampleFrame> {
    const charset = document.createElement("meta");
    charset.setAttribute("charset", "utf-8");
    document.head.prepend(charset);
    document.documentElement.lang = locale;
    document.documentElement.setAttribute("data-theme-mode", themeMode);
    const sources = releases
        .map((release) => collectionThemeSource(release, locale))
        .filter((source) => source !== null);
    const theme = defaultThemeSettings();
    theme.sources = sources;
    const selected = Object.fromEntries(
        sources.flatMap((source) =>
            source.categories.flatMap((category) =>
                category.tokens.flatMap((token) => {
                    const value = token.defaults?.[themeMode] ?? token.defaults?.light;
                    return value === undefined ? [] : [[token.id, value]];
                }),
            ),
        ),
    );
    theme.themes = [{ id: "example", name: "Example", values: { light: selected, dark: selected } }];
    theme.activeThemeId = "example";
    const themeCss = generateThemeCss(theme);
    const fileId = documentFileId(namespace ? "presentations" : "examples", example.id);
    const filename = `${fileId}--${preview.id}`;
    const path = `${namespace}${filename}`;
    const css = [
        "*,*::before,*::after{box-sizing:border-box}body{margin:0}[hidden]{display:none!important}",
        themeCss,
        VIEWER_CSS,
        ...rendered.renderableBlocs
            .filter((bloc) => rendered.usedTags.includes(bloc.id))
            .map((bloc) => bloc.styleCSS ?? ""),
    ].join("\n");
    files.set(`${path}.css`, new Blob([await resolveAssets(css)], { type: "text/css" }));
    for (const name of ["viewport", "color-scheme"]) {
        const meta = document.createElement("meta");
        meta.name = name;
        meta.content = name === "viewport" ? "width=device-width, initial-scale=1" : themeMode;
        document.head.append(meta);
    }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `${filename}.css`;
    document.head.append(link);
    const prefix = namespace ? "../" : "";
    const scripts = [
        `${prefix}bloc-runtime.js`,
        ...(rendered.requiresBindingRuntime ? [`${prefix}binding-core.js`] : []),
    ];
    for (const id of rendered.usedTags) {
        const bloc = byId.get(id);
        if (bloc?.kind === "component" && bloc.runtime?.viewJS) {
            files.set(blocScriptPath(id), new Blob([bloc.runtime.viewJS], { type: "text/javascript" }));
            scripts.push(`${prefix}${blocScriptPath(id)}`);
        }
    }
    for (const [path, bytes] of viewerAssets(release, example, locale, `${fileId}--viewer.js`)) {
        files.set(`${namespace}${path}`, bytes);
    }
    scripts.unshift(`${fileId}--viewer.js`);
    for (const src of scripts) {
        const script = document.createElement("script");
        script.src = src;
        script.defer = true;
        document.head.append(script);
    }
    files.set(`${path}.html`, new Blob([document.toString()], { type: "text/html" }));
    return {
        path: `${path}.html`,
        exampleId: example.id,
        previewId: preview.id,
        label: resolveCollectionTranslation(release, example.label, locale),
        description: resolveCollectionTranslation(release, example.description, locale),
        width: preview.frame.width,
        height: preview.frame.height,
        locale: locale,
        themeMode: themeMode,
    };
}
