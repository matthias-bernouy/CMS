import { prepareSourceEpochSource } from "./system/predecessor";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { runCommand } from "../../../../src/runtime/process";
export const historicalCommit = "bde42cc0f20953190832f9b8258edf86c07154cd";
export const historicalVersion = "0.1.0-upgrade-source";
export const compatibleCommit = "9a271c3618a895d9567c7e5c391da635c8ebab2f";
export const compatibleVersion = "0.1.0-upgrade-compatible";
export const compatibleSource = join(homedir(), ".codex/test-fixtures/ulvia-upgrades", compatibleCommit);
export const workspace = resolve(import.meta.dir, "../../../../../../..");
export const historicalSource = join(homedir(), ".codex/test-fixtures/ulvia-upgrades", historicalCommit);
async function prepareSource(source: string, commit: string) {
    if (!(await Bun.file(join(source, "package.json")).exists())) {
        await mkdir(source, { recursive: true });
        const archive = `${source}.tar`;
        await runCommand(["git", "archive", commit, "--output", archive], { cwd: workspace });
        await runCommand(["tar", "-xf", archive, "-C", source]);
    }
    await runCommand([process.execPath, "install", "--frozen-lockfile"], { cwd: source });
    await runCommand([process.execPath, "run", "infra/bootstrap.ts"], { cwd: source });
}
export async function prepareHistoricalSource() {
    await prepareSource(historicalSource, historicalCommit);
    await prepareSource(compatibleSource, compatibleCommit);
}
if (import.meta.main) {
    await prepareSourceEpochSource();
    await prepareHistoricalSource();
    for (const [source, commit, version] of [
        [historicalSource, historicalCommit, historicalVersion],
        [compatibleSource, compatibleCommit, compatibleVersion],
    ] as const) {
        for (const component of ["provider", "edge"]) {
            const image = `docker.io/cyaxis/ulvia-${component}:${version}`;
            const found = await runCommand(["docker", "image", "inspect", image], { allowFailure: true });
            const labels = found.exitCode === 0 ? JSON.parse(found.stdout)[0]?.Config?.Labels : undefined;
            if (
                labels?.["org.opencontainers.image.revision"] !== commit ||
                labels?.["org.opencontainers.image.version"] !== version
            ) {
                await runCommand(
                    [
                        "docker",
                        "build",
                        "--build-arg",
                        `IMAGE_VERSION=${version}`,
                        "--build-arg",
                        `VCS_REF=${commit}`,
                        "--file",
                        join(source, "infra/images", component, "Dockerfile"),
                        "--tag",
                        image,
                        source,
                    ],
                    { inherit: true },
                );
            }
        }
    }
}
