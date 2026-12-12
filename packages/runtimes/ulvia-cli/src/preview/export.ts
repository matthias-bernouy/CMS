import type { AdmittedCollectionRelease } from "@bernouy/repository/collections";
import {
    renderCollectionExamples,
    renderCollectionPresentations,
    parseExampleSettingOverrides,
    type CollectionExampleRenderOptions,
    type CollectionExampleRuntimes,
} from "@bernouy/repository/collections/rendering";

export async function exportCollectionDocuments(
    artifact: AdmittedCollectionRelease,
    dependencies: readonly AdmittedCollectionRelease[],
    runtimes: CollectionExampleRuntimes | undefined,
    options: CollectionExampleRenderOptions,
) {
    const examples = await renderCollectionExamples(artifact, dependencies, runtimes, options);
    const files = new Map(examples.files);
    const frames = [...examples.frames];
    const presentations = await renderCollectionPresentations(artifact, dependencies, runtimes, options);
    for (const [path, file] of presentations.files) {
        files.set(path, file);
    }
    frames.push(...presentations.frames);
    const blocPresentations = presentations.frames.map((frame) => ({ blocId: frame.exampleId, path: frame.path }));
    let pending = 0;
    const dynamic = async (path: string, url: URL): Promise<Blob | Response | undefined> => {
        if (!url.search) {
            return;
        }
        if (
            [...url.searchParams.keys()].some((key) => key !== "settings") ||
            !frames.some((frame) => frame.path === path && !path.startsWith("presentations/"))
        ) {
            return new Response(null, { status: 404 });
        }
        if (pending >= 4) {
            return new Response(null, { status: 503 });
        }
        pending++;
        try {
            const frame = frames.find((frame) => frame.path === path)!;
            const settings = parseExampleSettingOverrides(url.searchParams.get("settings"));
            const rendered = await renderCollectionExamples(artifact, dependencies, runtimes, {
                ...options,
                exampleId: frame.exampleId,
                previewId: frame.previewId,
                settings,
            });
            return rendered.files.get(path);
        } catch {
            return new Response(null, { status: 422 });
        } finally {
            pending--;
        }
    };
    return { files, frames, blocPresentations, dynamic };
}
