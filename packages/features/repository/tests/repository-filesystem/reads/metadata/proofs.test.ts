import { expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { admitCollectionRelease } from "@bernouy/repository/collections";
import { inlineCollectionVerifier } from "@bernouy/repository/collections/sources";
import { LocalCollectionRepository } from "repository/repository/filesystem/artifacts/collections";

test("proofs survive heavy metadata eviction, return independent DTOs and reject tampering or failed loads", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-verification-proofs-"));
    let validations = 0;
    const repository = new LocalCollectionRepository(root, {
        ...inlineCollectionVerifier,
        metadataJson: (...args) => {
            validations++;
            return inlineCollectionVerifier.metadataJson(...args);
        },
    });
    const get = (version: string) => repository.getMetadata("test", "test/large", version);
    try {
        await mkdir(join(root, "releases/test/large"), { recursive: true });
        const translations = {
            en: Object.fromEntries([
                ["name", "Large"],
                ...Array.from({ length: 1050 }, (_, i) => [`label-${i}`, "x".repeat(4000)]),
            ]),
        };
        let canonical = "";
        for (let i = 0; i < 3; i++) {
            const artifact = await admitCollectionRelease({
                kind: "collection",
                protocol: "ulvia-collection/v1",
                schemaDialect: "ulvia-schema/v1",
                publisherId: "test",
                collectionId: "test/large",
                version: `1.0.${i}`,
                name: "name",
                locale: "en",
                translations,
                blocs: [],
                assets: [],
            });
            await writeFile(join(root, `releases/test/large/1.0.${i}.json`), artifact.canonicalJson);
            if (i === 0) {
                canonical = artifact.canonicalJson;
            }
            expect(await get(`1.0.${i}`)).not.toBeNull();
        }
        expect(validations).toBe(3);
        const first = (await get("1.0.0"))!;
        (first.release.translations as Record<string, Record<string, string>>).en!.name = "mutated";
        expect((await get("1.0.0"))!.release.translations.en!.name).toBe("Large");
        expect(validations).toBe(3);
        const file = join(root, "releases/test/large/1.0.0.json");
        await writeFile(file, `${canonical}\n`);
        await expect(get("1.0.0")).rejects.toThrow();
        expect(validations).toBe(4);
        await writeFile(file, canonical);
        expect(await get("1.0.0")).not.toBeNull();
        expect(validations).toBe(5);
        await rm(file);
        expect(await get("1.0.0")).toBeNull();
        await writeFile(file, canonical);
        expect(await get("1.0.0")).not.toBeNull();
        expect(validations).toBe(6);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
}, 30_000);
