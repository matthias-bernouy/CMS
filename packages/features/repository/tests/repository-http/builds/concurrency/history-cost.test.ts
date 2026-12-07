import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { canonicalizeIJson } from "@bernouy/ulvia-contracts/protocol";
import { admitCollectionReleaseJson } from "repository/collections/core/admission/admitCollectionRelease";
import { LocalCollectionRepository } from "repository/repository/filesystem/artifacts/collections";
import { sourceFixture } from "../../../../../../../tests/fixtures/repository/sourceBuild";

test.each([0, 4, 12])(
    "reproduces finalization scanning %i unrelated releases before filtering its own history",
    async (count) => {
        const f = await sourceFixture();
        const root = join(f.root, "history-cost");
        try {
            const seed = new LocalCollectionRepository(root);
            for (let i = 0; i < count; i++) {
                const release = {
                    ...f.admission.release,
                    publisherId: "unrelated",
                    collectionId: "unrelated/kit",
                    version: `1.0.${i}`,
                };
                const artifact = await admitCollectionReleaseJson(canonicalizeIJson(release), f.envelope.assets);
                expect(await seed.store(artifact)).toBe(true);
            }
            const fresh = new LocalCollectionRepository(root);
            const reads = spyOn(fresh, "getMetadata");
            try {
                expect(await fresh.store(f.admission)).toBe(true);
                expect(reads.mock.calls.filter(([publisher]) => publisher === "unrelated")).toHaveLength(count);
                expect(reads.mock.calls).toHaveLength(count + 1);
                expect((await fresh.getMetadata("publisher", "publisher/kit", "1.0.0"))?.digest).toBe(
                    f.admission.digest,
                );
                expect(await fresh.listMetadata()).toHaveLength(count + 1);
            } finally {
                reads.mockRestore();
            }
        } finally {
            await f.close();
        }
    },
);
