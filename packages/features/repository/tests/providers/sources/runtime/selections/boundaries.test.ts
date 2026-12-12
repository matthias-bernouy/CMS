import { expect, test } from "bun:test";
import { SourceSelections } from "@bernouy/repository/sources/runtime";
import { selectionFixture, grants } from "./fixture";

test("foreign instance/site operations refuse before selection, installation or Source IO", async () => {
    const f = await selectionFixture();
    let reads = 0;
    const store = new SourceSelections(
        f.scope,
        {
            current: async () => {
                reads++;
                return null;
            },
            get: async () => {
                reads++;
                return null;
            },
            replace: async () => {
                throw new Error("unexpected write");
            },
        },
        {
            capture: async () => {
                throw new Error("unexpected dependencies");
            },
            isCurrent: async () => {
                throw new Error("unexpected dependencies");
            },
        },
        f.clock,
    );
    f.reads.length = 0;
    for (const patch of [{ instanceId: "foreign-instance" }, { siteId: "foreign-site" }]) {
        const scope = { ...f.scope, ...patch };
        expect(() => store.get(scope)).toThrow("another instance or site");
        expect(() => store.current(scope)).toThrow("another instance or site");
        await expect(store.replace(scope, f.selections, 0, grants)).rejects.toThrow("another instance or site");
        await expect(store.replace(f.scope, [{ ...f.selections[0], ...scope }], 0, grants)).rejects.toThrow();
    }
    expect(reads).toBe(0);
    expect(f.reads).toEqual([]);
});

test("invalid selections, policy and revision cannot create or change state", async () => {
    const f = await selectionFixture();
    const original = (await f.selectionStore.replace(f.scope, f.selections, 0, grants)).state;
    for (const value of [
        [{ ...f.selections[0], contractId: "example/notes" }],
        [{ ...f.selections[0], digest: `sha256:${"b".repeat(64)}` }],
        [{ ...f.selections[0], installationId: "not-approved" }],
        [{ ...f.selections[0], version: "2.0.0" }],
        [...f.selections, ...f.selections],
    ]) {
        await expect(f.selectionStore.replace(f.scope, value, 1, grants)).rejects.toThrow();
        expect(await f.selectionStore.get(f.scope)).toEqual(original);
    }
    for (const revision of [-1, 0.5, Number.NaN, Number.MAX_SAFE_INTEGER]) {
        await expect(f.selectionStore.replace(f.scope, [], revision, grants)).rejects.toThrow();
    }
    for (const policy of [
        undefined,
        {},
        { default: "allow-selected" },
        { default: "allow-selected", denied: [{ contractId: "example/notes", capabilityId: "notes.available" }] },
    ]) {
        await expect(f.selectionStore.replace(f.scope, [], 1, policy as never)).rejects.toThrow();
    }
    expect(await f.selectionStore.get(f.scope)).toEqual(original);
});

test("review pins must match every selected installation and capture caller arrays before yielding", async () => {
    const f = await selectionFixture();
    const snapshot = await f.dependencies.capture(f.selections, grants);
    await expect(f.dependencies.isCurrent(f.selections, [])).rejects.toThrow("count mismatch");
    const pins = structuredClone(snapshot.installations);
    const current = f.dependencies.isCurrent(f.selections, pins);
    Object.assign(pins[0]!, { authorityDigest: `sha256:${"b".repeat(64)}` });
    expect(await current).toBe(true);
    expect(await f.dependencies.isCurrent(f.selections, pins)).toBe(false);
    await expect(
        f.dependencies.isCurrent(f.selections, [{ ...pins[0]!, reference: { ...f.reference, siteId: "foreign" } }]),
    ).rejects.toThrow("coordinate mismatch");
    expect(() => f.store.authorityState(Array(129).fill(f.reference))).toThrow("count bound");
    expect(() => f.store.authorityState([f.reference, f.reference])).toThrow("Duplicate");
});
