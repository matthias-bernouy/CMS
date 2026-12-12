import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { runCommand } from "../../../../../src/runtime/process";

export const sourceEpochCommit = "44a020a7eb79d94602c5449d4d60d7c5e15e53ed";
export const sourceEpochVersion = "0.1.0-upgrade-source-epoch";
export const sourceEpochSource = join(homedir(), ".codex/test-fixtures/ulvia-upgrades/source-epoch", sourceEpochCommit);
const workspace = resolve(import.meta.dir, "../../../../../../../..");

/** Real predecessor binaries and images; no injected old documents substitute for the native baseline. */
export async function prepareSourceEpochSource() {
    const marker = join(sourceEpochSource, ".fixture-revision");
    if (!(await Bun.file(marker).exists())) {
        if (await Bun.file(join(sourceEpochSource, "package.json")).exists()) {
            throw new Error("Unowned predecessor fixture directory");
        }
        await mkdir(sourceEpochSource, { recursive: true });
        const archive = `${sourceEpochSource}.tar`;
        await runCommand(["git", "archive", sourceEpochCommit, "--output", archive], { cwd: workspace });
        await runCommand(["tar", "-xf", archive, "-C", sourceEpochSource]);
        await writeFile(marker, sourceEpochCommit);
    }
    if ((await Bun.file(marker).text()) !== sourceEpochCommit) {
        throw new Error("Predecessor fixture revision mismatch");
    }
    await runCommand([process.execPath, "install", "--frozen-lockfile"], { cwd: sourceEpochSource });
    await runCommand([process.execPath, "run", "infra/bootstrap.ts"], { cwd: sourceEpochSource });
    for (const component of ["provider", "edge"]) {
        const image = `docker.io/cyaxis/ulvia-${component}:${sourceEpochVersion}`;
        const found = await runCommand(["docker", "image", "inspect", image], { allowFailure: true });
        const labels = found.exitCode === 0 ? JSON.parse(found.stdout)[0]?.Config?.Labels : undefined;
        if (
            labels?.["org.opencontainers.image.revision"] === sourceEpochCommit &&
            labels?.["org.opencontainers.image.version"] === sourceEpochVersion
        ) {
            continue;
        }
        await runCommand(
            [
                "docker",
                "build",
                "--build-arg",
                `IMAGE_VERSION=${sourceEpochVersion}`,
                "--build-arg",
                `VCS_REF=${sourceEpochCommit}`,
                "--file",
                join(sourceEpochSource, "infra/images", component, "Dockerfile"),
                "--tag",
                image,
                sourceEpochSource,
            ],
            { inherit: true },
        );
    }
}
if (import.meta.main) {
    await prepareSourceEpochSource();
}
