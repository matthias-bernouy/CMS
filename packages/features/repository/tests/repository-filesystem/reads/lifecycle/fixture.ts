import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { admitCollectionRelease } from "repository/collections/core/admission/admitCollectionRelease";
import { LocalCollectionRepository } from "repository/repository/filesystem/artifacts/collections";
import { FilesystemRepositoryCatalogueIndex } from "repository/repository/filesystem/catalogueIndex";
import { FilesystemCollectionLifecycle } from "repository/repository/filesystem/mutations/lifecycle/service";
import { FilesystemRepositorySourceStore } from "repository/repository/sources/filesystem";

export const coordinate = { publisherId: "publisher", collectionId: "publisher/kit" };
export const DAY = 86400000;
export async function fixture() {
    const root = await mkdtemp(join(tmpdir(), "collection-lifecycle-"));
    let now = Date.parse("2026-12-11T12:00:00.000Z");
    const index = new FilesystemRepositoryCatalogueIndex(root);
    const repository = new LocalCollectionRepository(root);
    const lifecycle = new FilesystemCollectionLifecycle(
        root,
        () => index.invalidate(),
        30,
        () => now,
    );
    const sources = new FilesystemRepositorySourceStore(root);
    const add = async (version = "1.0.0", extra: Record<string, unknown> = {}) => {
        const bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
        const artifact = await admitCollectionRelease(
            {
                kind: "collection",
                protocol: "ulvia-collection/v1",
                schemaDialect: "ulvia-schema/v1",
                ...coordinate,
                version,
                name: "name",
                locale: "en",
                translations: { en: { name: "Kit" } },
                assets: [
                    {
                        id: "mark.svg",
                        mediaType: "image/svg+xml",
                        byteLength: bytes.length,
                        digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
                    },
                ],
                blocs: [],
                examples: [],
                exports: { blocs: [], themeTokens: [], assets: ["mark.svg"] },
                ...extra,
            },
            [{ id: "mark.svg", bytes }],
        );
        await repository.store(artifact);
        await sources.put(artifact.release.publisherId, artifact.release.collectionId, version, {
            sourceJson: "{}",
            releaseDigest: artifact.digest,
        });
        index.invalidate();
        return artifact;
    };
    return {
        root,
        index,
        repository,
        lifecycle,
        sources,
        add,
        now: () => now,
        advance: (days: number) => {
            now += days * DAY;
        },
        async close() {
            await lifecycle.close();
            await rm(root, { recursive: true, force: true });
        },
    };
}
