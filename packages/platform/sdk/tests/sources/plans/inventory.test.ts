import { expect, spyOn, test } from "bun:test";
import { defineSource, implementSource } from "@bernouy/ulvia-sdk";
import { compileSources, createSourceInventoryArtifact } from "@bernouy/ulvia-sdk/build";
import { createSource, loadSources } from "@bernouy/ulvia-sdk/runtime";
import { notesSource } from "../support";
import { sourceRuntimeFixture } from "../runtime/fixture";

function definitions() {
    const second = defineSource({ ...notesSource(), sourceId: "example/second" });
    const first = defineSource({
        ...notesSource(),
        requires: [
            {
                sourceId: second.sourceId,
                versionRange: "^1.0.0",
                capabilityId: "notes.read",
                optional: false,
            },
        ],
    });
    return [first, second];
}
test("native inventories share one metadata admission per Source and mount only the selected factories", async () => {
    const projections = [0, 0];
    const bindings = definitions().map((source, index) =>
        implementSource(source, {
            services: (_dependencies: {}) => {
                projections[index]++;
                return { notes: { read: () => "ready", write: () => {} } };
            },
        }),
    );
    const digest = spyOn(crypto.subtle, "digest");
    try {
        const compiling = compileSources(bindings);
        bindings.length = 0;
        const inventory = await compiling;
        expect(inventory.sources).toHaveLength(2);
        expect(inventory.implementations).toHaveLength(2);
        expect(digest).toHaveBeenCalledTimes(2);
        digest.mockClear();
        const artifact = createSourceInventoryArtifact(inventory);
        expect(digest).not.toHaveBeenCalled();
        const loaded = await loadSources(
            definitions().map((source, index) =>
                implementSource(source, {
                    services: (_dependencies: {}) => {
                        projections[index]++;
                        return { notes: { read: () => "ready", write: () => {} } };
                    },
                }),
            ),
            artifact,
        );
        expect(digest).toHaveBeenCalledTimes(2);
        expect(projections).toEqual([0, 0]);
        expect(() => createSourceInventoryArtifact({ ...inventory })).toThrow("code-owned build");
        const selected = loaded.implementations[0]!;
        const f = await sourceRuntimeFixture(selected, "native-inventory-test-signing-key-with-adequate-length");
        await createSource(selected, {}, f.options);
        expect(projections[0]).toBeGreaterThan(0);
        expect(projections[1]).toBe(0);
        expect(Reflect.set(loaded.implementations, "0", loaded.implementations[1])).toBe(false);
    } finally {
        digest.mockRestore();
    }
});

test("duplicate executable coordinates and missing inventory support refuse without service projection", async () => {
    const bindings = definitions().map((source) => implementSource(source));
    await expect(compileSources([])).rejects.toThrow("empty");
    await expect(compileSources([bindings[0]!, bindings[0]!])).rejects.toThrow("unique coordinates");
    const artifact = createSourceInventoryArtifact(await compileSources(bindings));
    let projections = 0;
    const code = definitions().map((source) =>
        implementSource(source, {
            services: (_dependencies: {}) => {
                projections++;
                return { notes: { read: () => "", write: () => {} } };
            },
        }),
    );
    for (const implementations of [
        artifact.implementations.slice(0, 1),
        artifact.implementations.toReversed(),
        [artifact.implementations[0], artifact.implementations[0]],
    ]) {
        await expect(loadSources(code, { ...artifact, implementations })).rejects.toThrow();
        expect(projections).toBe(0);
    }
});
