import { createNodeLogger } from "@bernouy/logging/node";
import { startWorkspaceWorker } from "./runtime/server";
import { workerCpuFingerprint } from "./assets";
import { initializeWorkerKeys } from "./operator/keys";
import { inspectWorker } from "./operator/inspect";
import { exportWorkspaceDisk } from "./operator/export";
const logger = createNodeLogger({ service: "sandbox-worker", format: "json", level: "info", includeErrorStack: false });
async function main() {
    const file = Bun.argv[2];
    if (file === "--inspect" || file === "--export-disk") {
        const target = Bun.argv[3];
        if (!target) {
            throw new Error("An absolute private operator input file is required");
        }
        process.stdout.write(
            JSON.stringify(file === "--inspect" ? await inspectWorker(target) : await exportWorkspaceDisk(target)) +
                "\n",
        );
        return;
    }
    if (file === "--describe-host") {
        // Machine-readable command result, not a server diagnostic record.
        process.stdout.write(
            JSON.stringify({ format: "sandbox-worker-host/v1", cpuFingerprint: await workerCpuFingerprint() }) + "\n",
        );
        return;
    }
    if (file === "--initialize-keys") {
        const target = Bun.argv[3];
        if (!target) {
            throw new Error("Specify an absolute new private key file");
        }
        await initializeWorkerKeys(target);
        process.stdout.write(JSON.stringify({ initialized: true }) + "\n");
        return;
    }
    if (!file) {
        throw new Error("Usage: sandbox-worker <absolute-private-configuration.json>");
    }
    const worker = await startWorkspaceWorker(file, logger);
    logger.info("workspace.worker.ready", { workerId: worker.config.workerId, transport: worker.config.listen.kind });
    const stop = () => {
        void worker.close().then(
            () => process.exit(0),
            () => {
                logger.error("workspace.worker.stop.requires-recovery", { workerId: worker.config.workerId });
                process.exit(1);
            },
        );
    };
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
}
if (import.meta.main) {
    void main().catch(() => {
        // Guest text and operator credential values must not enter diagnostics.
        logger.error("workspace.worker.start.refused", {});
        process.exitCode = 1;
    });
}
