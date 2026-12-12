import { expect, test } from "bun:test";
import { mkdtemp, rm, mkdir, readFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
    FilesystemRepositorySourceStore,
    convertedRepositorySourceSnapshots,
} from "@bernouy/repository/repository/sources";

function source(categories = ["category"]) {
    return JSON.stringify({
        files: [
            { path: "definition.json", content: JSON.stringify({ protocol: "ulvia-collection/v1" }) },
            {
                path: "blocs/panel/definition.json",
                content: JSON.stringify({
                    id: "proof--ui--panel",
                    categories,
                    examples: ["panel"],
                    defaultExample: "panel",
                }),
            },
            {
                path: "blocs/panel/settings/definition.json",
                content: JSON.stringify([
                    { id: "tone", label: "category", type: "string", default: "neutral", control: { kind: "text" } },
                ]),
            },
            { path: "examples/panel/definition.json", content: JSON.stringify({ id: "panel" }) },
            { path: "examples/panel/document.html", content: '<div cms-bloc="proof--ui--panel"></div>' },
        ],
    });
}
async function rows(root: string) {
    const result = [];
    for await (const row of convertedRepositorySourceSnapshots(root)) {
        result.push(row);
    }
    return result;
}
test("offline source conversion exports deterministic private drafts without modifying archived bytes", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-conversion-"));
    try {
        const store = new FilesystemRepositorySourceStore(root);
        const snapshot = { sourceJson: source(), releaseDigest: `sha256:${"a".repeat(64)}` };
        await store.put("proof", "proof/ui", "1.0.0", snapshot);
        await store.put("proof", "proof/ui", "1.1.0", { ...snapshot, sourceJson: source(["one", "two"]) });
        const file = join(root, "source-snapshots/proof/ui/1.0.0.json");
        const before = await readFile(file);
        await Bun.write(file + ".00000000-0000-0000-0000-000000000000.tmp", "Uncommitted bytes");
        const first = await rows(root);
        expect(first).toHaveLength(2);
        expect(first[0]!.conversion.valid).toBe(true);
        expect(first[1]!.conversion.valid).toBe(false);
        expect(first[1]!.conversion.sourceJson).toBeUndefined();
        expect(await rows(root)).toEqual(first);
        expect(await readFile(file)).toEqual(before);
        expect(await store.get("proof", "proof/ui", "1.0.0")).toEqual(snapshot);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
test("offline source conversion refuses symlinks and unexpected archive coordinates", async () => {
    const root = await mkdtemp(join(tmpdir(), "ulvia-source-boundaries-"));
    try {
        expect(await rows(root)).toEqual([]);
        await mkdir(join(root, "real"));
        await symlink(join(root, "real"), join(root, "source-snapshots"));
        await expect(rows(root)).rejects.toThrow("SOURCE_PATH");
        await rm(join(root, "source-snapshots"));
        await mkdir(join(root, "source-snapshots"));
        await Bun.write(join(root, "source-snapshots/unexpected.json"), "{}");
        await expect(rows(root)).rejects.toThrow("SOURCE_PATH");
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
