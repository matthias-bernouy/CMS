import { expect, test } from "bun:test";
import { mkdtemp, symlink, rm, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireExecutionHost } from "../../../src/runtime/instances/composition/execution/microvm/host";
const integration = process.env.ULVIA_RUN_EXECUTION_HOST === "1" ? test : test.skip;
integration(
    "the OS host lock fences a concurrent supervisor and aliases preserve its orphan ownership identity",
    async () => {
        const root = await mkdtemp(join(tmpdir(), "ulvia-execution-host-"));
        const directory = join(root, "state"),
            alias = join(root, "alias");
        let first: Awaited<ReturnType<typeof acquireExecutionHost>> | undefined;
        let next: Awaited<ReturnType<typeof acquireExecutionHost>> | undefined;
        try {
            first = await acquireExecutionHost(directory);
            await symlink(directory, alias);
            await expect(acquireExecutionHost(alias)).rejects.toThrow();
            expect(() => first!.assertHeld()).not.toThrow();
            await first.release();
            expect(() => first!.assertHeld()).toThrow("no longer live");
            next = await acquireExecutionHost(alias);
            expect(next.hostId).toBe(first.hostId);
            expect(next.epoch).not.toBe(first.epoch);
            await next.release();
            await chmod(directory, 0o755);
            await expect(acquireExecutionHost(directory)).rejects.toThrow("private directory");
        } finally {
            await next?.release();
            await first?.release();
            await rm(root, { recursive: true, force: true });
        }
    },
    30000,
);
