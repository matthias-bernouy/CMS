import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InMemoryReleaseCatalogue } from "repository/contracts/default-implementation/memory/InMemoryReleaseCatalogue";
import { prepareRemoteCollection } from "repository/repository/authoring/preparations/prepare";
test("the published minimal source and theme extension compile as an actual private preparation", async () => {
    const guide = await Bun.file(
        new URL("../../../../docs/authoring/sources/collection-source.md", import.meta.url),
    ).text();
    const blocks = [...guide.matchAll(/```json\n([\s\S]*?)\n```/gu)].map((match) => JSON.parse(match[1]!));
    const snapshot = blocks[0],
        extension = blocks[1];
    const translations = snapshot.files.find((f: { path: string }) => f.path === "translations/en/base.json");
    translations.content = JSON.stringify({ ...JSON.parse(translations.content), ...extension.translations });
    snapshot.files.push(...extension.files);
    const root = await mkdtemp(join(tmpdir(), "ulvia-documentation-theme-"));
    try {
        const result = await prepareRemoteCollection(
            {
                root,
                contracts: new InMemoryReleaseCatalogue(),
                readAsset: async () => {
                    throw new Error("No assets expected");
                },
            },
            JSON.stringify(snapshot),
            async () => ({
                state: "incomplete",
                repositoryId: null,
                origin: "https://repository.example.test",
                reason: "Local source admission only",
            }),
        );
        expect(result.collectionId).toBe("your-namespace/guide-kit");
        expect(result.digest).toMatch(/^sha256:[a-f0-9]{64}$/u);
        expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
