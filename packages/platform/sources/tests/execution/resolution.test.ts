import { expect, test } from "bun:test";
import { resolveSource } from "@bernouy/ulvia-sources";
import { sourceGraphFixture } from "../graphFixture";

test("native Source resolution retains every exact owner and reads each ancestor once", async () => {
    const { leaf, reader } = await sourceGraphFixture();
    let reads = 0;
    const resolved = await resolveSource(
        {
            get: async (id, version) => {
                reads++;
                return reader.get(id, version);
            },
        },
        leaf,
    );
    expect(resolved.digest).toBe(leaf.digest);
    expect(resolved.release).toBe(leaf.release);
    expect(resolved.lineage.map(({ release }) => release.sourceId)).toEqual([
        "example/leaf",
        "example/middle",
        "example/base",
    ]);
    expect(resolved.capabilities.map(({ owner, definition }) => [owner.sourceId, definition.id])).toEqual([
        ["example/base", "notes.base"],
        ["example/middle", "notes.middle"],
        ["example/leaf", "notes.leaf"],
    ]);
    for (const { owner } of resolved.capabilities) {
        expect(owner.digest).toBe((await reader.get(owner.sourceId, owner.version))!.digest);
    }
    expect(reads).toBe(2);
    expect(Object.isFrozen(resolved.capabilities)).toBe(true);
});

test("native Source resolution refuses missing or aliased ancestors and unverified admissions", async () => {
    const { leaf, sources } = await sourceGraphFixture();
    await expect(resolveSource({ get: async () => null }, leaf)).rejects.toThrow("exact coordinate");
    await expect(resolveSource({ get: async () => sources[0]! }, leaf)).rejects.toThrow("exact coordinate");
    await expect(resolveSource({ get: async () => null }, { ...leaf })).rejects.toThrow("verified admission");
});
