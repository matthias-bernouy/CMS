import { expect, test } from "bun:test";
import { upgradeFixture } from "./fixture";
import { seedHistorical } from "./seed";
import { historicalVersion } from "./historical";
import { crashMigration } from "./faults/migration";
import { crashProvider } from "./faults/provider";
import { crashOpening } from "./faults/opening";
import { journal } from "./runtime/database";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
const journey = process.env.ULVIA_RUN_UPGRADE_CRASH_JOURNEY === "1" ? test : test.skip;
journey(
    "Source CLI refuses a legacy target before maintenance and the matching historical CLI recovers the 1.0.25 Forms upgrade",
    async () => {
        const f = await upgradeFixture(true);
        try {
            console.info("[upgrade-crash] install and populate historical Forms 1.1 using its real CLI/API");
            expect(await f.run("old", ["apply", "--version", historicalVersion])).toBe(0);
            const data = await seedHistorical(f);
            await data.legacy();
            const refused = await f.run("current", [
                "upgrade",
                "--version",
                f.targetVersion,
                "--backup-directory",
                join(f.root, "unsupported-checkpoint"),
            ]);
            expect(refused).not.toBe(0);
            expect(await readFile(join(f.root, "cli-1.log"), "utf8")).toContain("native Source-state APIs v1");
            expect(await journal(f)).toBeNull();
            await data.legacy();
            console.info(
                "[upgrade-crash] SIGKILL during partially committed Forms migration, restore original binary/data",
            );
            await crashMigration(f, data);
            console.info("[upgrade-crash] SIGKILL new paused Provider, automatic rollback and old API replay");
            await crashProvider(f, data);
            console.info(
                "[upgrade-crash] successful retry, then kill CLI after activation and retain new writes on resume",
            );
            await crashOpening(f, data);
        } finally {
            await f.close();
        }
    },
    900000,
);

journey(
    "MCP retirement refuses historical installed releases and restores the original binary and data",
    async () => {
        const f = await upgradeFixture();
        try {
            expect(await f.run("old", ["apply", "--version", historicalVersion])).toBe(0);
            const data = await seedHistorical(f);
            const backup = join(f.root, "retired-release-checkpoint");
            expect(
                await f.run("new", ["upgrade", "--version", f.targetVersion, "--backup-directory", backup]),
            ).not.toBe(0);
            expect(await journal(f)).toBeNull();
            await data.legacy();
            expect(
                await stat(join(backup, "migration")).then(
                    () => true,
                    () => false,
                ),
            ).toBe(false);
            const output = await readFile(join(f.root, "cli-1.log"), "utf8");
            expect(output).toContain("Upgrade failed before traffic opening. Previous installation restored.");
            expect(output).toContain("Diagnostic: PROVIDER_RELEASE_UNSUPPORTED.");
        } finally {
            await f.close();
        }
    },
    900000,
);
