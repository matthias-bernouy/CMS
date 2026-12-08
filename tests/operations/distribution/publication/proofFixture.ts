import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileHash } from "../../../../infra/distribution/files";
import { readReceipt } from "../../../../infra/distribution/receipt";
import {
    UPGRADE_CHECKS,
    UPGRADE_SOURCE_REVISION,
    UPGRADE_MARKER,
    buildFingerprint,
} from "../../../../infra/releases/validation/proof";

export async function upgradeProofFixture(root: string, version: string) {
    const receipt = await readReceipt(root, version);
    const directory = join(root, "validation-fixture");
    await mkdir(directory);
    const evidence = {
        version,
        revision: receipt.revision,
        sourceRevision: UPGRADE_SOURCE_REVISION,
        checks: UPGRADE_CHECKS,
    };
    const log = join(directory, "upgrade.log");
    await writeFile(log, UPGRADE_MARKER + JSON.stringify(evidence) + "\n");
    await writeFile(
        join(root, "upgrade-validation.json"),
        JSON.stringify({
            schema: "ulvia.release-upgrade-validation/v1",
            ...evidence,
            buildDigest: buildFingerprint(receipt),
            logFile: "validation-fixture/upgrade.log",
            logSha256: await fileHash(log),
            validatedAt: new Date().toISOString(),
        }),
    );
}
