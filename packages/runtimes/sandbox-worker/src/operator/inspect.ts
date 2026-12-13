import { FileWorkspaceStore, workspaceKey } from "@bernouy/sandbox/workspaces";
import { join } from "node:path";
import { readWorkerConfiguration } from "../configuration";
import { workerKeys } from "../keys";
/** Read-only operator inventory. It neither reconciles staging files nor changes compute or authority. */
export async function inspectWorker(file: string) {
    const config = await readWorkerConfiguration(file),
        encryption = await workerKeys(config.keyRingFile, config.workerId);
    try {
        const rows = await new FileWorkspaceStore(
            join(config.stateDirectory, "records"),
            encryption.field,
            4096,
            true,
        ).load();
        return {
            format: "sandbox-worker-inspection/v1",
            workerId: config.workerId,
            items: rows.map((r) => ({
                key: workspaceKey(r),
                id: r.id,
                owner: r.owner,
                revision: r.revision,
                incarnation: r.incarnation,
                state: r.state,
                imageDigest: r.imageDigest,
                savedGeneration: r.snapshot?.generation ?? 0,
                failure: r.failure,
            })),
        };
    } finally {
        encryption.clear();
    }
}
