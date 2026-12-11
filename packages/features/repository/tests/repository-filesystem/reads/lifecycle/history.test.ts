import { expect, test } from "bun:test";
import { rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, coordinate } from "./fixture";

test("deleted versions retain compatibility constraints without downloadable release bytes", async () => {
    const f = await fixture();
    try {
        await f.add("1.0.0", {
            states: [{ id: "selection", scope: "page", schema: { type: "string", maxLength: 100 } }],
        });
        await f.lifecycle.change({ ...coordinate, version: "1.0.0", expectedRevision: 0, reason: "Delete" }, true);
        f.advance(31);
        await f.lifecycle.purgeDue();
        expect(await f.repository.get("publisher", "publisher/kit", "1.0.0")).toBeNull();
        const path = join(f.root, "metadata", "collection-history", "publisher", "kit", "1.0.0.json");
        const history = JSON.parse(await readFile(path, "utf8"));
        expect(history.release.examples).toEqual([]);
        expect(history.release.translations).toEqual({ en: {} });
        await expect(
            f.add("2.0.0", { states: [{ id: "selection", scope: "page", schema: { type: "string", maxLength: 10 } }] }),
        ).rejects.toThrow("Incompatible");
        await f.add("1.1.0", {
            states: [{ id: "selection", scope: "page", schema: { type: "string", maxLength: 200 } }],
        });
        await rm(path);
        await expect(f.add("1.2.0")).rejects.toThrow("compatibility history is missing");
    } finally {
        await f.close();
    }
});
