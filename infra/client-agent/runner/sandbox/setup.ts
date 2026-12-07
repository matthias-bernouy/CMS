import { rm } from "node:fs/promises";
import { join } from "node:path";
import { docker } from "../docker";
import type { Fixture } from "../docker";
import type { Connection, ModelSettings, Variant } from "../types";
import { startWorker } from "./worker";
import { verifyWorkerPackage } from "./package";

export async function prepareEnvironment(
    fixture: Fixture,
    directory: string,
    variant: Variant,
    connection: Connection,
    settings: ModelSettings,
) {
    const environment = await startWorker(
        fixture,
        directory,
        variant,
        connection,
        settings.workspace,
        settings.sdkPackage,
    );
    const cleanup = async () => {
        await docker(["rm", "-f", environment.worker]).catch(() => {});
        await rm(environment.configPath, { force: true });
        await rm(join(environment.workspace, ".connection"), { recursive: true, force: true });
    };
    try {
        // Expected identity comes from settings independently of the mount argument.
        const runtimePackage =
            variant === "sdk"
                ? await verifyWorkerPackage(environment.worker, directory, settings.sdkPackage)
                : undefined;
        return { ...environment, runtimePackage, cleanup };
    } catch (error) {
        await cleanup();
        throw error;
    }
}
