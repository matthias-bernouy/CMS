import { prepareDemonstrationBody } from "./viewer";
import { finishExampleFrame } from "./frame";
import { applyExampleSettings, type ExampleSettingOverrides } from "./controls";
import type { CollectionExample } from "../../interfaces/CollectionExample";
import { createExampleContext } from "./context";
import { collectionDocumentWithDefaults } from "../../core/validation/examples/document";
import { parseHTML } from "linkedom";
import { renderPageDocument } from "@bernouy/content/rendering";
import { loadBindingCoreRuntimeEntry, loadBlocRuntimeEntry } from "@bernouy/content/runtime-assets";
import { parseCollectionAssetReference } from "@bernouy/content/page-document";
import type { AdmittedCollectionRelease } from "../../interfaces/CollectionAdmission";
import { projectCollectionTextSource } from "../../integration/content/texts";

export type CollectionExampleFrame = {
    path: string;
    exampleId: string;
    previewId: string;
    label: string;
    description: string;
    width: number;
    height: number;
    locale: string;
    themeMode: "light" | "dark";
};

export type CollectionExampleRenderOptions = {
    locale?: string;
    themeMode?: "light" | "dark";
    exampleId?: string;
    previewId?: string;
    settings?: ExampleSettingOverrides;
};

export type CollectionExampleRuntimes = { blocRuntime: string; bindingCore: string };

export type CollectionExampleExport = {
    files: ReadonlyMap<string, Blob>;
    frames: readonly CollectionExampleFrame[];
};

/** Uses the normal document renderer; callers own browser execution and output persistence. */
export async function renderCollectionExamples(
    artifact: AdmittedCollectionRelease,
    dependencies: readonly AdmittedCollectionRelease[] = [],
    runtimes?: CollectionExampleRuntimes,
    options: CollectionExampleRenderOptions = {},
): Promise<CollectionExampleExport> {
    return renderDocuments(artifact, dependencies, runtimes, options, artifact.release.examples ?? []);
}

export async function renderDocuments(
    artifact: AdmittedCollectionRelease,
    dependencies: readonly AdmittedCollectionRelease[],
    runtimes: CollectionExampleRuntimes | undefined,
    options: CollectionExampleRenderOptions,
    documents: readonly CollectionExample[],
    namespace = "",
): Promise<CollectionExampleExport> {
    let locale: string;
    try {
        locale = Intl.getCanonicalLocales(options.locale ?? artifact.release.locale)[0]!;
    } catch {
        throw new TypeError("Invalid example rendering locale");
    }
    const themeMode = options.themeMode ?? "light";
    if (!locale || (themeMode !== "light" && themeMode !== "dark")) {
        throw new TypeError("Invalid example rendering context");
    }
    const { releases, files, assets, byId, renderable, resolveAssets } = createExampleContext(
        artifact,
        dependencies,
        namespace ? "../assets" : "assets",
    );
    const runtimeAssets = runtimes ?? {
        blocRuntime: new TextDecoder().decode((await loadBlocRuntimeEntry()).raw),
        bindingCore: new TextDecoder().decode((await loadBindingCoreRuntimeEntry()).raw),
    };
    files.set("bloc-runtime.js", new Blob([runtimeAssets.blocRuntime], { type: "text/javascript" }));
    files.set("binding-core.js", new Blob([runtimeAssets.bindingCore], { type: "text/javascript" }));
    const frames: CollectionExampleFrame[] = [];
    for (const example of documents) {
        if (options.exampleId !== undefined && example.id !== options.exampleId) {
            continue;
        }
        for (const preview of example.previews) {
            if (options.previewId !== undefined && preview.id !== options.previewId) {
                continue;
            }
            const { document } = parseHTML("<!doctype html><html><head></head><body></body></html>");
            const rendered = await renderPageDocument(
                document.body,
                applyExampleSettings(
                    artifact.release,
                    example,
                    collectionDocumentWithDefaults(artifact.release, example.document, releases),
                    options.settings ?? {},
                    releases,
                ),
                {
                    repository: {
                        getRenderableBlocs: async () => renderable,
                        getBlocViewJS: async (id) => {
                            const bloc = byId.get(id);
                            return bloc?.kind === "component" ? (bloc.runtime?.viewJS ?? null) : null;
                        },
                        getContentTexts: async () =>
                            releases.map((collection) => projectCollectionTextSource({ collection })),
                    },
                    language: locale,
                    prepareBody: prepareDemonstrationBody,
                    resolveContributedAssets: resolveAssets,
                    resolveSvgSources: async (sources) =>
                        new Map(
                            await Promise.all(
                                sources.map(async (source) => {
                                    const reference = parseCollectionAssetReference(source);
                                    const bytes = reference
                                        ? assets.get(`${reference.collectionId}/${reference.assetId}`)
                                        : undefined;
                                    if (!bytes) {
                                        throw new Error(`Unknown SVG example asset: ${source}`);
                                    }
                                    return [source, new Uint8Array(await bytes.arrayBuffer())] as const;
                                }),
                            ),
                        ),
                },
            );
            frames.push(
                await finishExampleFrame(
                    document,
                    rendered,
                    artifact.release,
                    releases,
                    example,
                    preview,
                    files,
                    byId,
                    resolveAssets,
                    locale,
                    themeMode,
                    namespace,
                ),
            );
        }
    }
    return { files, frames };
}
