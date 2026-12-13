import { seedSourceDemos } from "./system/demos";
import { expect, test } from "bun:test";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { upgradeFixture } from "./fixture";
import { sourceEpochCommit } from "./system/predecessor";
import { crashProvider } from "./faults/provider";
import { until, journal } from "./runtime/database";
import { seedSystem } from "./system/seed";

const journey = process.env.ULVIA_RUN_UPGRADE_CRASH_JOURNEY === "1" ? test : test.skip;
journey(
    "reviewed 1.0.27 Source migration preserves Registry, accounts, PATs, Pages, receipts and rollback/restart recovery",
    async () => {
        const f = await upgradeFixture(false, "sources");
        try {
            console.info(
                `[system-upgrade] populate the real 1.0.27 CLI/API, including public Registry bytes (${f.root})`,
            );
            expect(await f.run("old", ["apply", "--version", f.sourceVersion])).toBe(0);
            const control = await seedSystem(f);
            const demos = await seedSourceDemos(f);
            const data = {
                ...control,
                legacy: async () => {
                    await control.legacy();
                    await demos.verify();
                },
                current: async () => {
                    await control.current();
                    await demos.verify();
                },
            };
            await data.legacy();
            console.info("[system-upgrade] kill the paused candidate Provider and verify cold rollback");
            await crashProvider(f, data);
            console.info(
                "[system-upgrade] retry, activate, commit new data and kill CLI before activation acknowledgement",
            );
            const barrier = join(f.root, "system-opening-barrier");
            const cli = await f.start(
                "new",
                ["upgrade", "--version", f.targetVersion, "--backup-directory", join(f.root, "system-checkpoint")],
                { ULVIA_UPGRADE_PROXY_BARRIER: barrier },
            );
            await until(async () => {
                if (typeof cli.child.exitCode === "number") {
                    throw new Error(`System upgrade ended before opening; inspect ${f.root}`);
                }
                return Bun.file(`${barrier}.ready`).exists();
            }, 360_000);
            expect((await journal(f)).phase).toBe("opening");
            await data.current();
            await control.verifyCollectionExports();
            const submission = { ...data.submission, attemptId: crypto.randomUUID() };
            const receipt = await data.form("/forms/v2/submit", submission);
            const file = join(f.paths.cmsFiles, "after-system-activation");
            await writeFile(file, "new committed payload");
            cli.kill();
            expect(await cli.result).toBe(137);
            expect(await f.run("new", ["upgrade"])).toBe(0);
            expect(await journal(f)).toBeNull();
            await data.current();
            await control.verifyCollectionExports();
            expect(await data.form("/forms/v2/submit", submission)).toEqual(receipt);
            expect(await readFile(file, "utf8")).toBe("new committed payload");
            console.info("[system-upgrade] stop/start the activated stack and recheck retained data and credentials");
            expect(await f.run("new", ["stop"])).toBe(0);
            expect(await f.run("new", ["start"])).toBe(0);
            await data.current();
            await control.verifyCollectionExports();
            expect(await data.form("/forms/v2/submit", submission)).toEqual(receipt);
            expect(await readFile(file, "utf8")).toBe("new committed payload");
        } finally {
            await f.close();
        }
        if (process.env.ULVIA_UPGRADE_TARGET_REVISION) {
            console.log(
                "ULVIA_RELEASE_UPGRADE_VALIDATED " +
                    JSON.stringify({
                        version: f.targetVersion,
                        revision: process.env.ULVIA_UPGRADE_TARGET_REVISION,
                        sourceRevision: sourceEpochCommit,
                        checks: ["baseline-upgrade", "rollback-before-opening", "restart", "activation-recovery"],
                    }),
            );
        }
    },
    900000,
);
