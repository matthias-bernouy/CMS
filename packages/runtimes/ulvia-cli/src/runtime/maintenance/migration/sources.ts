import { mkdir, lstat } from "node:fs/promises";
import { join, isAbsolute, resolve } from "node:path";
import { composeWorker } from "../../stack/orchestration/compose";
import { deploymentProject } from "../../stack/orchestration/deployment/artifacts";
import type { UlviaPaths } from "../../paths";
import type { LocalServicesState } from "../../stack/orchestration/state";
import { parseSourceMaintenancePlan } from "./sources-protocol";
import { assertNativeMigrationStopped } from "./offline";

/** Protected upgrade already holds the installation mutation lock and a verified complete cold checkpoint. */
export async function nativeSourceMaintenance(
    paths: UlviaPaths,
    target: LocalServicesState,
    backup: string,
    digest?: string,
) {
    if (
        !isAbsolute(backup) ||
        resolve(backup) !== backup ||
        /[\r\n:,]/u.test(backup) ||
        (digest !== undefined && !/^sha256:[a-f0-9]{64}$/u.test(digest))
    ) {
        throw new Error("Invalid native Source maintenance checkpoint or digest");
    }
    await assertNativeMigrationStopped(paths);
    const output = join(backup, "migration");
    if (digest) {
        await mkdir(output, { recursive: true, mode: 0o700 });
        const stat = await lstat(output);
        if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0) {
            throw new Error("Migration output directory must be private and regular");
        }
    }
    const project = await deploymentProject(paths, target);
    const result = await composeWorker(project, [
        "run",
        "--rm",
        "--no-deps",
        "--volume",
        `${backup}:/checkpoint:ro`,
        ...(digest ? ["--volume", `${output}:/migration:rw`] : []),
        "--entrypoint",
        "bun",
        "provider",
        "--no-macros",
        "run",
        "packages/runtimes/ulvia-provider-server/src/maintenance/system/native-state/operator/upgrade.ts",
        ...(digest ? ["apply", "/checkpoint", digest, "/migration"] : ["plan", "/checkpoint"]),
    ]);
    const plan = parseSourceMaintenancePlan(result.stdout);
    if (digest && plan.digest !== digest) {
        throw new Error("Native Source maintenance response changed its approved digest");
    }
    return plan;
}
