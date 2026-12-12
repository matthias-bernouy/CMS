import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileCollectionSources } from "@bernouy/repository/repository/authoring/build";
import { encodePublicationUpload } from "@bernouy/repository/repository/publication";
import { authoredFixture } from "../../../fixtures/authored";
import type { ContractParentReference } from "@bernouy/ulvia-sources/language";
import type { CollectionRelease } from "@bernouy/repository/collections";

/** Compile authored bytes locally during preparation; measured builds still compile inside the real Provider. */
export async function publicationCollection(
    namespace: string,
    implementation: ContractParentReference,
    extraFiles: readonly Readonly<{ path: string; content: string }>[] = [],
    options: Readonly<{
        suffix?: string;
        documents?: boolean;
        version?: string;
        configuration?: CollectionRelease["configuration"];
        label?: string;
        description?: string;
    }> = {},
) {
    const authored = authoredFixture("collection", namespace, implementation, options.suffix ?? "fixture");
    const files = JSON.parse(authored.sourceJson).files as { path: string; content: string }[];
    if (options.version || options.configuration || options.description !== undefined) {
        const definition = files.find((file) => file.path === "definition.json")!;
        definition.content = JSON.stringify({
            ...JSON.parse(definition.content),
            ...(options.version ? { version: options.version } : {}),
            ...(options.configuration ? { configuration: options.configuration } : {}),
            ...(options.description === undefined ? {} : { description: "collection.description" }),
        });
    }
    if (options.label !== undefined || options.description !== undefined) {
        const translation = files.find((file) => file.path === "translations/en/base.json")!;
        translation.content = JSON.stringify({
            ...JSON.parse(translation.content),
            ...(options.label === undefined ? {} : { "collection.name": options.label }),
            ...(options.description === undefined ? {} : { "collection.description": options.description }),
        });
    }
    if (options.documents) {
        const root = files.find((file) => file.path === "definition.json")!;
        root.content = JSON.stringify({ ...JSON.parse(root.content), protocol: "ulvia-collection/v2" });
        const definition = files.find(
            (file) => file.path.startsWith("blocs/") && file.path.endsWith("/definition.json"),
        )!;
        const original = JSON.parse(definition.content);
        const { categories, examples: _examples, defaultExample: _default, ...bloc } = original;
        const basePath = definition.path.slice(0, -"definition.json".length);
        const markup = files.find((file) => file.path === basePath + "markup.html")!.content;
        const initial = files.find((file) => file.path === "examples/panel/document.html")!.content;
        const presentation = extraFiles.find((file) => file.path === "examples/example-000/document.html")!.content;
        for (let index = 0; index < 64; index++) {
            const id = index === 0 ? bloc.id : `${bloc.id}-${index}`;
            const path = index === 0 ? basePath : `blocs/${id}/`;
            const content = JSON.stringify({
                ...bloc,
                id,
                category: categories[0],
                subcategory: "performance.example.label",
                tags: ["performance.example.description"],
            });
            if (index === 0) {
                definition.content = content;
            } else {
                files.push(
                    { path: path + "definition.json", content },
                    { path: path + "markup.html", content: markup },
                );
            }
            files.push(
                { path: path + "initial.html", content: initial.replaceAll(bloc.id, id) },
                {
                    path: path + "presentation.html",
                    content: (index === 0 ? presentation : initial).replaceAll(bloc.id, id),
                },
            );
        }
    }
    const bytes = new TextEncoder().encode("Immutable performance collection asset.\n");
    const sourceJson = JSON.stringify({
        files: [...files, ...extraFiles],
        assets: [{ path: "assets/performance.txt", fileId: "fixture-bytes", generation: "fixture-generation" }],
    });
    const workspace = await mkdtemp(join(tmpdir(), "ulvia-performance-collection-"));
    try {
        const compiled = await compileCollectionSources(workspace, sourceJson, [{ id: "performance.txt", bytes }]);
        const { canonicalJson, digest, release } = compiled.admission;
        const declarations = release.assets.map(({ id, digest: assetDigest, byteLength }) => ({
            id,
            digest: assetDigest,
            byteLength,
        }));
        const assets = await Promise.all(
            compiled.admission.assets.map(async (asset) => ({
                id: asset.id,
                bytes: new Uint8Array(await asset.bytes.arrayBuffer()),
                digest: declarations.find(({ id }) => id === asset.id)!.digest,
            })),
        );
        return {
            ...authored,
            version: release.version,
            canonicalJson,
            digest,
            assets,
            sourceJson: compiled.sourceJson,
            manifest: encodePublicationUpload({
                kind: "collection",
                canonicalJson,
                assets: declarations,
                sourceJson: compiled.sourceJson,
            }),
            release,
        };
    } finally {
        await rm(workspace, { recursive: true, force: true });
    }
}
