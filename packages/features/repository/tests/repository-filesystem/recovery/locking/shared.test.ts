import { expect, test } from "bun:test";
import { join } from "node:path";
import {
    acquireFilesystemLease,
    withRepositoryReadLock,
    withRepositoryWriteLock,
} from "repository/repository/filesystem/core/lock";
import { uploadFixture } from "../uploadFixtures";

test("shared ownership fences coexist across processes and exclude an ownership writer", async () => {
    const f = await uploadFixture();
    const path = join(f.root, ".write-lock");
    const lease = await acquireFilesystemLease(path, { shared: true });
    try {
        const source = `import { acquireFilesystemLease } from "@bernouy/repository/repository/filesystem";
            const path = Bun.argv.at(-1);
            const read = await acquireFilesystemLease(path, { shared: true });
            await read.assertOwnership(); await read.release();
            try { await acquireFilesystemLease(path); process.exit(1); }
            catch (e) { if (e.name !== "FilesystemLeaseBusyError") throw e; }`;
        const child = Bun.spawn([process.execPath, "--no-macros", "-e", source, path], {
            stdout: "pipe",
            stderr: "pipe",
        });
        expect({ code: await child.exited, stderr: await new Response(child.stderr).text() }).toEqual({
            code: 0,
            stderr: "",
        });
        await lease.assertOwnership();
    } finally {
        await lease.release();
    }
    await withRepositoryWriteLock(f.root, async () => {
        await expect(acquireFilesystemLease(path, { shared: true })).rejects.toMatchObject({
            failure: { reason: "busy", phase: "storage" },
        });
    });
    await f.close();
});

test("a cancelled ownership reader never runs after the writer releases its fence", async () => {
    const f = await uploadFixture();
    const controller = new AbortController();
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const held = withRepositoryWriteLock(f.root, async () => {
        entered.resolve();
        await resume.promise;
    });
    await entered.promise;
    let mutations = 0;
    try {
        const pending = withRepositoryReadLock(
            f.root,
            async () => {
                mutations++;
            },
            controller.signal,
        );
        setTimeout(() => controller.abort(new Error("caller cancelled")), 20);
        await expect(pending).rejects.toThrow("caller cancelled");
        resume.resolve();
        await held;
        await Bun.sleep(30);
        expect(mutations).toBe(0);
        await withRepositoryReadLock(f.root, async () => {
            mutations++;
        });
        expect(mutations).toBe(1);
    } finally {
        resume.resolve();
        await held;
        await f.close();
    }
});
