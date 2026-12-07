import { expect, test } from "bun:test";
import { collectPages, mapLimit } from "@bernouy/ulvia-client";
test("pagination drains exact cursors, counts loaded volume, and stops on loops or bounds", async () => {
    const cursors: (string | undefined)[] = [];
    expect(
        await collectPages(async (cursor) => {
            cursors.push(cursor);
            return cursor ? { items: [2], nextCursor: null } : { items: [1], nextCursor: "next" };
        }),
    ).toEqual([1, 2]);
    expect(cursors).toEqual([undefined, "next"]);
    let calls = 0;
    await expect(
        collectPages(async () => {
            calls++;
            return { items: [1], nextCursor: "same" };
        }),
    ).rejects.toThrow("repeated");
    expect(calls).toBe(2);
    for (const options of [{ maxItems: 1 }, { maxBytes: 2 }]) {
        await expect(collectPages(async () => ({ items: ["large", "data"] }), options)).rejects.toThrow("budget");
    }
    await expect(collectPages(async () => ({ items: [], nextCursor: "more" }), { maxPages: 1 })).rejects.toThrow(
        "page budget",
    );
    const signal = AbortSignal.abort();
    await expect(
        collectPages(
            async () => {
                throw new Error("must not run");
            },
            { signal },
        ),
    ).rejects.toThrow();
});
test("parallel mapping preserves order, bounds concurrency and settles active writes before reporting failure", async () => {
    let active = 0;
    let maximum = 0;
    const values = await mapLimit(
        [3, 1, 2],
        async (value) => {
            active++;
            maximum = Math.max(maximum, active);
            await Bun.sleep(value);
            active--;
            return value * 2;
        },
        { concurrency: 2 },
    );
    expect(values).toEqual([6, 2, 4]);
    expect(maximum).toBe(2);
    const started: number[] = [];
    let settled = false;
    await expect(
        mapLimit(
            [0, 1, 2, 3],
            async (item) => {
                started.push(item);
                if (item === 0) {
                    throw new Error("declared refusal");
                }
                await Bun.sleep(5);
                settled = true;
                return item;
            },
            { concurrency: 2 },
        ),
    ).rejects.toThrow("active operations settled");
    expect(started).toEqual([0, 1]);
    expect(settled).toBe(true);
    let attempts = 0;
    await expect(
        mapLimit([1], async () => {
            attempts++;
            throw new Error("uncertain command");
        }),
    ).rejects.toThrow();
    expect(attempts).toBe(1);
    await expect(mapLimit([1], async (x) => x, { concurrency: 17 })).rejects.toThrow();
    await expect(mapLimit([1], async (x) => x, { signal: AbortSignal.abort() })).rejects.toThrow();
});
