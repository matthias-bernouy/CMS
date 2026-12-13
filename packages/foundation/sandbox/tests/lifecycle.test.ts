import { expect, test } from "bun:test";
import { readdir, readlink, appendFile } from "node:fs/promises";
import { join } from "node:path";
import type { KekProvider } from "@bernouy/envelope-crypto";
import { sealSnapshotFile, openSnapshotFile } from "../src/exports/snapshots";
import { fixture, binding } from "./fixture";
async function openDescriptors(root: string) {
    const files = await readdir("/proc/self/fd");
    const targets = await Promise.all(files.map((name) => readlink(`/proc/self/fd/${name}`).catch(() => "")));
    return targets.filter((target) => target.startsWith(root));
}
test("cancellation while waiting for a key releases source handles without output", async () => {
    const f = await fixture();
    const controller = new AbortController();
    const keys: KekProvider = {
        activeKeyId: f.keys.activeKeyId,
        hasKey: (id) => f.keys.hasKey(id),
        wrap: (key) => f.keys.wrap(key),
        unwrap: (wrapped, id) => f.keys.unwrap(wrapped, id),
        async generateDek() {
            const result = await f.keys.generateDek();
            controller.abort();
            return result;
        },
    };
    try {
        await expect(sealSnapshotFile({ ...f.options, keys, signal: controller.signal })).rejects.toThrow();
        expect(await openDescriptors(f.root)).toEqual([]);
        expect((await readdir(f.root)).filter((name) => name !== "source")).toEqual([]);
    } finally {
        await f.cleanup();
    }
});
test("authority inputs are captured before an asynchronous key lookup", async () => {
    const f = await fixture();
    const original = { ...binding };
    const mutable = { ...f.options, binding: { ...binding } };
    const keys: KekProvider = {
        activeKeyId: f.keys.activeKeyId,
        hasKey: (id) => f.keys.hasKey(id),
        wrap: (key) => f.keys.wrap(key),
        unwrap: (wrapped, id) => f.keys.unwrap(wrapped, id),
        async generateDek() {
            mutable.binding.scopeId = "changed-owner";
            mutable.destination = join(f.root, "wrong-target");
            return f.keys.generateDek();
        },
    };
    try {
        const manifest = await sealSnapshotFile({ ...mutable, keys });
        expect(manifest.binding).toEqual(original);
        expect(await Bun.file(f.sealed).exists()).toBe(true);
        expect(await Bun.file(join(f.root, "wrong-target")).exists()).toBe(false);
        await openSnapshotFile({ ...f.options, source: f.sealed, destination: f.restored }, manifest);
        expect(await openDescriptors(f.root)).toEqual([]);
    } finally {
        await f.cleanup();
    }
});
test("a failed authentication closes every file descriptor and retains no partial plaintext", async () => {
    const f = await fixture();
    try {
        const manifest = await sealSnapshotFile(f.options);
        await expect(
            openSnapshotFile(
                { ...f.options, source: f.sealed, destination: f.restored },
                { ...manifest, tag: Buffer.alloc(16).toString("base64") },
            ),
        ).rejects.toThrow();
        expect(await openDescriptors(f.root)).toEqual([]);
        expect((await readdir(f.root)).sort()).toEqual(["sealed", "source"]);
    } finally {
        await f.cleanup();
    }
});

test("growth after the initial stat stays bounded and removes the partial ciphertext", async () => {
    const f = await fixture();
    const keys: KekProvider = {
        activeKeyId: f.keys.activeKeyId,
        hasKey: (id) => f.keys.hasKey(id),
        wrap: (key) => f.keys.wrap(key),
        unwrap: (wrapped, id) => f.keys.unwrap(wrapped, id),
        async generateDek() {
            await appendFile(f.source, Buffer.alloc(65536));
            return f.keys.generateDek();
        },
    };
    try {
        await expect(sealSnapshotFile({ ...f.options, keys, maxBytes: f.bytes.byteLength })).rejects.toThrow(
            "grew beyond",
        );
        expect(await Bun.file(f.sealed).exists()).toBe(false);
        expect(await openDescriptors(f.root)).toEqual([]);
        expect(await readdir(f.root)).toEqual(["source"]);
    } finally {
        await f.cleanup();
    }
});
