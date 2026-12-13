import { workspaceOperationMilliseconds } from "./budgets";
import { acquireMicrovmHost } from "@bernouy/sandbox/firecracker";
import { FileWorkspaceStore, MicrovmWorkspaceDriver, WorkspaceController } from "@bernouy/sandbox/workspaces";
import { join } from "node:path";
import { readWorkerConfiguration } from "../configuration";
import { verifyWorkerAssets } from "../assets";
import { workerKeys } from "../keys";
import { workspaceNetwork } from "./network";
import { listenWorker } from "./listener";
import type { Logger } from "@bernouy/logging";
export async function startWorkspaceWorker(configurationFile: string, logger: Logger) {
    const config = await readWorkerConfiguration(configurationFile);
    const imageDigest = await verifyWorkerAssets(config);
    const host = await acquireMicrovmHost(config.stateDirectory);
    let clearEncryption = () => {};
    let closed = false;
    try {
        const encryption = await workerKeys(config.keyRingFile, config.workerId);
        clearEncryption = encryption.clear;
        const driver = new MicrovmWorkspaceDriver({
            ...config.machine,
            hostId: host.hostId,
            imageDigest,
            directory: join(config.stateDirectory, "machines"),
            keys: encryption.keys,
            network: workspaceNetwork(config, host.assertHeld),
        });
        const controller = await WorkspaceController.open({
            driver,
            store: new FileWorkspaceStore(join(config.stateDirectory, "records"), encryption.field, 4096),
            limits: config.limits,
            now: Date.now,
            assertHeld: host.assertHeld,
        });
        const listener = await listenWorker(config, controller, () => ({
            workerId: config.workerId,
            hostId: host.hostId,
            epoch: host.epoch,
            resources: {
                cpus: config.machine.cpus,
                hostMemoryMiB: config.machine.hostMemoryMiB,
                guestMemoryMiB: config.machine.guestMemoryMiB,
                diskBytes: config.machine.diskBytes,
            },
        }));
        let tick: Promise<void> | undefined;
        const timer = setInterval(() => {
            if (closed || tick) {
                return;
            }
            const signal = AbortSignal.timeout(workspaceOperationMilliseconds);
            const started = Date.now();
            tick = controller
                .tick(signal)
                .catch(() => {
                    logger.error("workspace.reconciliation.required", {
                        workerId: config.workerId,
                        reason: signal.aborted ? "operation-deadline" : "reconciliation-required",
                        elapsedMilliseconds: Date.now() - started,
                    });
                })
                .finally(() => {
                    tick = undefined;
                });
        }, 1000);
        return {
            config,
            controller,
            async close() {
                if (closed) {
                    return;
                }
                closed = true;
                clearInterval(timer);
                await listener.stopAccepting();
                const deadline = Date.now() + workspaceOperationMilliseconds + 10000;
                while (listener.handler.activeConnections && Date.now() < deadline) {
                    await Bun.sleep(50);
                }
                listener.handler.abort();
                try {
                    await tick;
                    await controller.close(AbortSignal.timeout(workspaceOperationMilliseconds));
                } finally {
                    await listener.close();
                    encryption.clear();
                    await host.release();
                }
            },
        };
    } catch (error) {
        clearEncryption();
        await host.release();
        throw error;
    }
}
