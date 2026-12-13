import { sourceEpochCommit, sourceEpochVersion, sourceEpochSource } from "./system/predecessor";
import { prepareSmokeNetworks } from "../../fixtures/runtimeImages";
import { runCommand } from "../../../../src/runtime/process";
import { localServicesIdentity } from "../../../../src/runtime/stack/orchestration/state";
import { ownedContainers } from "./runtime/containers";
import { upgradeDockerPath } from "./runtime/docker";
import { mkdtemp, mkdir, cp, chmod, open, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resolveUlviaPaths } from "../../../../src/runtime/paths";
import { sourceStackRelease } from "../../../../src/runtime/stack/releases/local";
import {
    compatibleCommit,
    compatibleVersion,
    compatibleSource,
    historicalCommit,
    historicalSource,
    historicalVersion,
    workspace,
} from "./historical";
export async function upgradeFixture(
    compatible = false,
    sourceMode: "historical" | "system" | "sources" = "historical",
) {
    const oldSource =
        sourceMode === "sources" ? sourceEpochSource : sourceMode === "system" ? compatibleSource : historicalSource;
    const sourceVersion =
        sourceMode === "sources" ? sourceEpochVersion : sourceMode === "system" ? compatibleVersion : historicalVersion;
    const sourceRevision =
        sourceMode === "sources" ? sourceEpochCommit : sourceMode === "system" ? compatibleCommit : historicalCommit;
    const root = await mkdtemp(join(workspace, "artifacts/upgrade-crash-"));
    const bin = join(root, "bin");
    await mkdir(bin);
    await cp(upgradeDockerPath, join(bin, "docker"));
    await chmod(join(bin, "docker"), 0o755);
    const ports = Array.from({ length: 2 }, () =>
        Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }),
    );
    const http = ports[0]!.port!,
        provider = ports[1]!.port!;
    for (const port of ports) {
        port.stop(true);
    }
    const targetVersion = compatible ? compatibleVersion : (process.env.ULVIA_SMOKE_IMAGE_VERSION ?? "0.1.0-verify");
    const environment = {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        ULVIA_UPGRADE_REAL_DOCKER: Bun.which("docker")!,
        ULVIA_DATA_DIR: join(root, "data"),
        ULVIA_CONFIG_DIR: join(root, "client"),
        ULVIA_HTTP_PORT: String(http),
        ULVIA_PROVIDER_PORT: String(provider),
        ULVIA_UPGRADE_LOCAL_PROVIDER: `docker.io/cyaxis/ulvia-provider:${targetVersion}`,
        ULVIA_UPGRADE_LOCAL_EDGE: `docker.io/cyaxis/ulvia-edge:${targetVersion}`,
    };
    const executables = new Map<string, string>();
    for (const [name, source, version] of [
        ["old", oldSource, sourceVersion],
        ["new", compatible ? compatibleSource : workspace, targetVersion],
        ...(compatible ? [["current", workspace, targetVersion] as const] : []),
    ] as const) {
        const release = await sourceStackRelease(
            version,
            join(source, "packages/runtimes/ulvia-cli/src/runtime/stack/orchestration/definitions"),
        );
        const build = await Bun.build({
            entrypoints: [join(source, "packages/runtimes/ulvia-cli/src/index.ts")],
            outdir: join(root, name),
            target: "bun",
            packages: "bundle",
            external: ["css-tree", "playwright"],
            define: {
                __ULVIA_CLI_VERSION__: JSON.stringify(version),
                __ULVIA_DEFAULT_STACK_VERSION__: JSON.stringify(version),
                __ULVIA_STACK_RELEASE__: JSON.stringify(release),
            },
        });
        if (!build.success) {
            throw new AggregateError(build.logs, "Historical upgrade CLI build failed");
        }
        await mkdir(join(root, name, "node_modules"));
        await symlink(
            join(source, "packages/features/repository/node_modules/css-tree"),
            join(root, name, "node_modules/css-tree"),
        );
        await symlink(
            join(source, "packages/runtimes/ulvia-cli/node_modules/playwright"),
            join(root, name, "node_modules/playwright"),
        );
        executables.set(name, join(root, name, "index.js"));
    }
    let sequence = 0;
    const active = new Set<() => void>();
    const start = async (name: "old" | "new" | "current", args: string[], extra: Record<string, string> = {}) => {
        const output = await open(join(root, `cli-${sequence++}.log`), "w", 0o600);
        const child = Bun.spawn(["setsid", process.execPath, executables.get(name)!, ...args], {
            env: { ...environment, ...extra },
            stdout: output.fd,
            stderr: output.fd,
        });
        const kill = () => {
            try {
                process.kill(-child.pid, "SIGKILL");
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
                    throw error;
                }
            }
        };
        active.add(kill);
        const result = child.exited.then(async (code) => {
            active.delete(kill);
            await output.close();
            return code;
        });
        return {
            child,
            result,
            kill,
        };
    };
    const run = async (name: "old" | "new" | "current", args: string[], extra: Record<string, string> = {}) => {
        const code = await (await start(name, args, extra)).result;
        if (name === "old" && args[0] === "apply" && code !== 0) {
            const states = (await runtime.list()).map((row: any) => ({ name: row.Name, state: row.State }));
            await writeFile(join(root, "predecessor-startup-failure.json"), JSON.stringify(states), { mode: 0o600 });
        }
        return code;
    };
    const paths = resolveUlviaPaths(environment);
    const runtime = ownedContainers(
        paths,
        environment.ULVIA_UPGRADE_REAL_DOCKER,
        targetVersion,
        compatible ? compatibleCommit : process.env.ULVIA_UPGRADE_TARGET_REVISION,
        { version: sourceVersion, revision: sourceRevision },
    );
    const cleanupNetworks = await prepareSmokeNetworks(environment);
    return {
        root,
        paths,
        sourceMode,
        predecessorFormsVersion: sourceMode === "sources" ? "3.0.0" : "2.0.0",
        environment,
        targetVersion,
        sourceVersion,
        currentFormsVersion: compatible ? "2.0.0" : "3.0.0",
        origin: `http://control.localhost:${http}`,
        run,
        start,
        containers: runtime.list,
        assertImage: runtime.assert,
        async close() {
            for (const kill of active) {
                kill();
            }
            await Bun.sleep(100);
            await runCommand(
                [
                    environment.ULVIA_UPGRADE_REAL_DOCKER,
                    "rm",
                    "--force",
                    `${localServicesIdentity(paths).projectName}-maintenance`,
                ],
                { allowFailure: true },
            );
            try {
                await runtime.remove();
            } finally {
                await cleanupNetworks();
            }
            // Retain logs and checkpoints as crash evidence; discard disposable live data only.
            await rm(paths.data, { recursive: true, force: true });
        },
    };
}
export type UpgradeFixture = Awaited<ReturnType<typeof upgradeFixture>>;
