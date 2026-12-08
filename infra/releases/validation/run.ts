import { isDeepStrictEqual } from "node:util";
import { join, relative, resolve } from "node:path";
import { mkdtemp, open, rename, writeFile } from "node:fs/promises";
import { withRepositoryWriteLock } from "@bernouy/repository/repository/filesystem/lock";
import { command } from "../../process";
import { inspectImages } from "../../images/inspection";
import { distributionRoot, versionArgument } from "../../distribution/options";
import { readReceipt } from "../../distribution/receipt";
import { fileHash } from "../../distribution/files";
import { readUpgradeValidation, buildFingerprint, UPGRADE_SOURCE_REVISION, UPGRADE_CHECKS } from "./proof";
import { assertReviewedUpgrade, UPGRADE_SOURCE_VERSION } from "./policy";

const root = resolve(import.meta.dir, "../../..");
const version = versionArgument(Bun.argv.slice(2), "Usage: bun run validate-upgrade --version <version>");
assertReviewedUpgrade(version);
await withRepositoryWriteLock(join(root, "artifacts/distributions"), async () => {
    const distribution = distributionRoot(root, version);
    const receipt = await readReceipt(distribution, version);
    async function unchanged() {
        const head = (await command(["git", "rev-parse", "HEAD"], { cwd: root, capture: true })).trim();
        const changed = (
            await command(["git", "status", "--porcelain", "--untracked-files=normal"], { cwd: root, capture: true })
        )
            .split("\n")
            .filter((line) => line && !line.slice(3).startsWith("docs/"));
        if (head !== receipt.revision || changed.length) {
            throw new Error(
                "Upgrade validation requires the committed build revision and unchanged executable sources",
            );
        }
        if (
            !isDeepStrictEqual(receipt, await readReceipt(distribution, version)) ||
            !isDeepStrictEqual(receipt.images, await inspectImages(version, receipt.revision))
        ) {
            throw new Error("Build artifacts or image identities changed during upgrade validation");
        }
    }
    await unchanged();
    console.log(`Validating the reviewed ${UPGRADE_SOURCE_VERSION} upgrade to ${version}.`);
    await command(
        [process.execPath, "run", "packages/runtimes/ulvia-cli/tests/stack/maintenance/upgrade/historical.ts"],
        { cwd: root },
    );
    const directory = await mkdtemp(join(distribution, "validation-"));
    const log = join(directory, "upgrade.log");
    const output = await open(log, "wx", 0o600);
    let status: number;
    try {
        const child = Bun.spawn(
            [
                process.execPath,
                "--no-macros",
                "test",
                "packages/runtimes/ulvia-cli/tests/stack/maintenance/upgrade/system.journey.test.ts",
            ],
            {
                cwd: root,
                env: {
                    ...process.env,
                    ULVIA_RUN_UPGRADE_CRASH_JOURNEY: "1",
                    ULVIA_SMOKE_IMAGE_VERSION: version,
                    ULVIA_UPGRADE_TARGET_REVISION: receipt.revision,
                },
                stdout: output.fd,
                stderr: output.fd,
            },
        );
        status = await child.exited;
        await output.sync();
    } finally {
        await output.close();
    }
    if (status !== 0) {
        throw new Error(`Upgrade validation failed; inspect ${log}. Nothing was published.`);
    }
    await unchanged();
    const proof = {
        schema: "ulvia.release-upgrade-validation/v1",
        version,
        revision: receipt.revision,
        buildDigest: buildFingerprint(receipt),
        sourceRevision: UPGRADE_SOURCE_REVISION,
        checks: UPGRADE_CHECKS,
        logFile: relative(distribution, log),
        logSha256: await fileHash(log),
        validatedAt: new Date().toISOString(),
    };
    const temporary = join(directory, "proof.json");
    await writeFile(temporary, JSON.stringify(proof, null, 2) + "\n", { mode: 0o600 });
    await rename(temporary, join(distribution, "upgrade-validation.json"));
    await readUpgradeValidation(distribution, version, receipt);
    console.log(`Upgrade validation sealed for Ulvia ${version} at ${receipt.revision}.`);
});
