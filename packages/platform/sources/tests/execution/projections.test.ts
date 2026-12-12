import { expect, spyOn, test } from "bun:test";
import { admitSourceRelease } from "@bernouy/ulvia-sources";
import { sourceExecutionProjection } from "@bernouy/ulvia-sources/execution";
import { retainSourceProjection } from "../../src/core/projections";
import { projectSourceExecution } from "../../src/core/execution/projection";
import { sourceFixture, emptyReader } from "../fixture";

test("Source admission hashes only the Source; explicit concurrent bridge loads coalesce", async () => {
    const value = await sourceFixture();
    const digest = spyOn(crypto.subtle, "digest");
    try {
        const source = await admitSourceRelease(value, emptyReader);
        expect(digest).toHaveBeenCalledTimes(1);
        const [first, second] = await Promise.all([
            sourceExecutionProjection(source),
            sourceExecutionProjection(source),
        ]);
        expect(first).toBe(second);
        expect(digest).toHaveBeenCalledTimes(2);
        expect(Object.isFrozen(first.api.release)).toBe(true);
        expect(Reflect.set(first.api.release, "name", "modified")).toBe(false);
        expect(await sourceExecutionProjection(source)).toBe(first);
        expect(digest).toHaveBeenCalledTimes(2);
    } finally {
        digest.mockRestore();
    }
});

test("failed bridge loads release pending state and reject unverified Source clones", async () => {
    const source = await admitSourceRelease(await sourceFixture(), emptyReader);
    let loads = 0;
    retainSourceProjection(source, async () => {
        loads++;
        if (loads === 1) {
            throw new Error("transient bridge failure");
        }
        return projectSourceExecution(source);
    });
    await expect(sourceExecutionProjection(source)).rejects.toThrow("transient bridge failure");
    const [first, second] = await Promise.all([sourceExecutionProjection(source), sourceExecutionProjection(source)]);
    expect(first).toBe(second);
    expect(loads).toBe(2);
    await expect(sourceExecutionProjection({ ...source })).rejects.toThrow("verified execution projection");
});
