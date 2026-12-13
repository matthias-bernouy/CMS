import { expect, test } from "bun:test";
import { mkdtemp, open, readFile, stat, writeFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { copyWorkspaceDisk } from "../src/workspaces/driver/sparse";
test("workspace disk cloning preserves exact bytes and holes, refuses replacement and never follows source links", async () => {
    const root = await mkdtemp(join(tmpdir(), "sparse-workspace-"));
    try {
        const source = join(root, "source"),
            destination = join(root, "destination"),
            size = 16 * 1024 ** 2;
        const file = await open(source, "wx");
        await file.truncate(size);
        await file.write(Buffer.from("first"), 0, 5, 0);
        await file.write(Buffer.from("last"), 0, 4, size - 4);
        await file.close();
        await copyWorkspaceDisk(source, destination, size, AbortSignal.timeout(10000));
        expect(await readFile(destination)).toEqual(await readFile(source));
        expect((await stat(destination)).blocks * 512).toBeLessThan(size / 2);
        expect((await stat(destination)).mode & 0o777).toBe(0o600);
        await expect(copyWorkspaceDisk(source, destination, size, AbortSignal.timeout(10000))).rejects.toThrow();
        expect(await readFile(destination)).toEqual(await readFile(source));
        const link = join(root, "link");
        await symlink(source, link);
        await expect(
            copyWorkspaceDisk(link, join(root, "foreign"), size, AbortSignal.timeout(10000)),
        ).rejects.toThrow();
        expect(await Bun.file(join(root, "foreign")).exists()).toBe(false);
        await expect(
            copyWorkspaceDisk(source, join(root, "invalid"), size + 1, AbortSignal.timeout(10000)),
        ).rejects.toThrow();
        expect(await Bun.file(join(root, "invalid")).exists()).toBe(false);
        const cancelled = new AbortController();
        cancelled.abort();
        await expect(copyWorkspaceDisk(source, join(root, "cancelled"), size, cancelled.signal)).rejects.toThrow();
        expect(await Bun.file(join(root, "cancelled")).exists()).toBe(false);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
