import { expect, test } from "bun:test";
import { installationRecord } from "repository/repository/sources/runtime/core/state";
import { installationFixture } from "./fixture";

test("native pages preserve ordering and fence cursors to their tenant/filter", async () => {
    const f = await installationFixture();
    const other = await installationFixture("example/other");
    f.sources.set("example/other", other.source);
    for (const id of ["three", "one", "two"]) {
        await f.store.approve({ ...f.command, candidate: { ...f.command.candidate, id } });
    }
    await f.store.approve(other.command);
    const first = await f.store.page({ limit: 1, sourceId: "example/notes" });
    expect(first.items.map((row) => row.installation.id)).toEqual(["one"]);
    const rest = await f.store.page({ limit: 100, sourceId: "example/notes", after: first.nextCursor });
    expect(rest.items.map((row) => row.installation.id)).toEqual(["three", "two"]);
    expect(rest.nextCursor).toBeUndefined();
    const complete = await f.store.page({ limit: 100 });
    expect(complete.items).toHaveLength(4);
    for (const input of [
        { limit: 100, after: first.nextCursor },
        { limit: 100, sourceId: "example/other", after: first.nextCursor },
        { limit: 0 },
        { limit: 101 },
        { limit: 1.5 },
        { limit: 1, unknown: true },
        { limit: 1, after: "not-json" },
    ]) {
        await expect(f.store.page(input)).rejects.toThrow();
    }
    const cursor = JSON.parse(Buffer.from(first.nextCursor!, "base64url").toString());
    cursor.instanceId = "foreign";
    await expect(
        f.store.page({
            limit: 1,
            sourceId: "example/notes",
            after: Buffer.from(JSON.stringify(cursor)).toString("base64url"),
        }),
    ).rejects.toThrow("another query");
    expect(await f.store.page({ limit: 100 })).toEqual(complete);
});

test("pages refuse more than 8 MiB of records while bounded slices remain readable", async () => {
    const f = await installationFixture();
    for (let index = 0; index < 20; index++) {
        await f.records.insert(
            await installationRecord(
                {
                    ...f.installation,
                    id: `large-${index.toString().padStart(2, "0")}`,
                    configuration: { payload: "x".repeat(470_000) },
                },
                1,
            ),
        );
    }
    await expect(f.store.page({ limit: 100 })).rejects.toThrow("8 MiB");
    let after: string | undefined;
    let count = 0;
    do {
        const page = await f.store.page({ limit: 8, ...(after ? { after } : {}) });
        count += page.items.length;
        after = page.nextCursor;
    } while (after);
    expect(count).toBe(20);
});
