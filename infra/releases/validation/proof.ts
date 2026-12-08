import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileHash } from "../../distribution/files";
import type { BuildReceipt } from "../../distribution/receipt";
import { assertReviewedUpgrade, UPGRADE_SOURCE_REVISION } from "./policy";
export { UPGRADE_SOURCE_REVISION } from "./policy";

export const UPGRADE_CHECKS = [
    "baseline-upgrade",
    "rollback-before-opening",
    "restart",
    "activation-recovery",
] as const;
export const UPGRADE_MARKER = "ULVIA_RELEASE_UPGRADE_VALIDATED ";
export const buildFingerprint = (receipt: BuildReceipt) =>
    createHash("sha256").update(JSON.stringify(receipt)).digest("hex");

export async function readUpgradeValidation(root: string, version: string, receipt: BuildReceipt) {
    assertReviewedUpgrade(version);
    const file = join(root, "upgrade-validation.json");
    const refuse = () =>
        new Error(
            `Missing or stale upgrade validation for ${version}. Run bun run validate-upgrade --version ${version} against this exact build before publishing.`,
        );
    try {
        const stat = await lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16384) {
            throw refuse();
        }
        const bytes = await readFile(file, "utf8");
        const proof = JSON.parse(bytes);
        if (
            proof.schema !== "ulvia.release-upgrade-validation/v1" ||
            proof.version !== version ||
            proof.revision !== receipt.revision ||
            proof.buildDigest !== buildFingerprint(receipt) ||
            proof.sourceRevision !== UPGRADE_SOURCE_REVISION ||
            JSON.stringify(proof.checks) !== JSON.stringify(UPGRADE_CHECKS) ||
            typeof proof.logFile !== "string" ||
            !/^validation-[A-Za-z0-9]+\/upgrade\.log$/u.test(proof.logFile) ||
            typeof proof.validatedAt !== "string" ||
            !Number.isFinite(Date.parse(proof.validatedAt))
        ) {
            throw refuse();
        }
        const directory = await lstat(join(root, proof.logFile.split("/")[0]));
        const log = join(root, proof.logFile);
        const logStat = await lstat(log);
        if (
            !directory.isDirectory() ||
            directory.isSymbolicLink() ||
            !logStat.isFile() ||
            logStat.isSymbolicLink() ||
            logStat.size > 64 * 1024 * 1024 ||
            proof.logSha256 !== (await fileHash(log))
        ) {
            throw refuse();
        }
        const markers = (await readFile(log, "utf8")).split("\n").filter((line) => line.startsWith(UPGRADE_MARKER));
        const evidence = markers.length === 1 ? JSON.parse(markers[0]!.slice(UPGRADE_MARKER.length)) : null;
        if (
            evidence?.version !== version ||
            evidence?.revision !== receipt.revision ||
            evidence?.sourceRevision !== UPGRADE_SOURCE_REVISION ||
            JSON.stringify(evidence?.checks) !== JSON.stringify(UPGRADE_CHECKS)
        ) {
            throw refuse();
        }
        return createHash("sha256").update(bytes).digest("hex");
    } catch (cause) {
        throw new Error(refuse().message, { cause });
    }
}
