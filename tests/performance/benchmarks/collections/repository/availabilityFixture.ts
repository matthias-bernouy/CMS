import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { admitCollectionRelease } from "@bernouy/repository/collections";

/** Synthetic metadata only: approximate the incident's volume without copying production documents. */
export async function availabilityFixture() {
    const root = await mkdtemp(join(tmpdir(), "ulvia-availability-measurement-"));
    const counts = [78, 29, 23, 20, 20, 15, 10, 5];
    const template = await admitCollectionRelease({
        kind: "collection",
        protocol: "ulvia-collection/v1",
        schemaDialect: "ulvia-schema/v1",
        publisherId: "synthetic",
        collectionId: "synthetic/kit-0",
        version: "1.0.0",
        name: "name",
        locale: "en",
        blocs: [],
        assets: [],
        translations: {
            en: Object.fromEntries([
                ["name", "Synthetic measurement"],
                ...Array.from({ length: 102 }, (_, i) => [`label-${i}`, "x".repeat(4000)]),
            ]),
        },
    });
    let bytes = 0;
    try {
        for (const [collection, count] of counts.entries()) {
            const directory = join(root, "releases/synthetic", `kit-${collection}`);
            await mkdir(directory, { recursive: true });
            for (let version = 0; version < count; version++) {
                const canonical = canonicalizeIJson({
                    ...template.release,
                    collectionId: `synthetic/kit-${collection}`,
                    version: `1.0.${version}`,
                });
                bytes += Buffer.byteLength(canonical);
                await writeFile(join(directory, `1.0.${version}.json`), canonical);
            }
        }
        const candidate = await admitCollectionRelease({
            ...template.release,
            publisherId: "independent",
            collectionId: "independent/kit",
            translations: { en: { name: "Independent publication" } },
        });
        return {
            root,
            candidate,
            shape: {
                collections: counts.length,
                releases: counts.reduce((a, b) => a + b, 0),
                metadataBytes: bytes,
                history: counts,
            },
            close: () => rm(root, { recursive: true, force: true }),
        };
    } catch (error) {
        await rm(root, { recursive: true, force: true });
        throw error;
    }
}
