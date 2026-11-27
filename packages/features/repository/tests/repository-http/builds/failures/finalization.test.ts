import { expect, test } from "bun:test";
import { join } from "node:path";
import { publishBuiltCollection } from "repository/repository/filesystem/builds/collections";
import { InMemoryReleaseCatalogue } from "repository/exports/contracts/catalogue";
import { LocalCollectionRepository } from "repository/repository/filesystem/artifacts/collections";
import { FilesystemRepositorySourceStore } from "repository/repository/sources/filesystem";
import { sourceFixture } from "../../../../../../../tests/fixtures/repository/sourceBuild";

test("final admission reports its validation rule before overwriting any existing release or sources", async () => {
    const f = await sourceFixture();
    const root = join(f.root, "finalization");
    const contracts = new InMemoryReleaseCatalogue();
    try {
        const built = { admission: f.admission, sourceJson: f.sourceJson };
        await publishBuiltCollection(root, built, contracts);
        const repository = new LocalCollectionRepository(root);
        const sources = new FilesystemRepositorySourceStore(root);
        const before = await sources.get("publisher", "publisher/kit", "1.0.0");
        const invalid = JSON.parse(f.admission.canonicalJson);
        invalid.name = 42;
        await expect(
            publishBuiltCollection(
                root,
                {
                    ...built,
                    admission: { ...f.admission, canonicalJson: JSON.stringify(invalid) },
                },
                contracts,
            ),
        ).rejects.toMatchObject({
            publicationDiagnostic: {
                code: "validation_failed",
                issues: [expect.objectContaining({ attribute: "$.name" })],
            },
        });
        expect((await repository.listMetadata()).map(({ digest }) => digest)).toEqual([f.admission.digest]);
        expect(await sources.get("publisher", "publisher/kit", "1.0.0")).toEqual(before);
    } finally {
        await f.close();
    }
});
