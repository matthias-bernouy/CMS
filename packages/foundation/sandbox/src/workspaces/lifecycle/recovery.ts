import type { WorkspaceIdentity } from "../../interfaces/Workspace";
import { WorkspaceFault } from "../state";
import type { WorkspaceState } from "../state";
import { workspaceView } from "../records";
/** Explicit memory-loss acknowledgement. This never repeats an execution or restores an older disk over a live one. */
export function recoverWorkspace(
    state: WorkspaceState,
    identity: WorkspaceIdentity,
    incarnation: number,
    revision: number,
    acknowledgeMemoryLoss: boolean,
    signal: AbortSignal,
) {
    return state.run(identity, async () => {
        const record = state.get(identity);
        if (!acknowledgeMemoryLoss) {
            throw new WorkspaceFault("INVALID_INPUT");
        }
        if (record.incarnation !== incarnation || record.revision !== revision) {
            throw new WorkspaceFault("STALE_TARGET");
        }
        if (record.state !== "failed") {
            throw new WorkspaceFault("RECOVERY_REQUIRED");
        }
        // Failed compute remains reserved. The old VMM is physically stopped before the replacement boots.
        signal.throwIfAborted();
        await state.options.driver.stop(record);
        record.incarnation++;
        record.state = "resuming";
        await state.save(record);
        try {
            await state.options.driver.recover(record, signal);
            signal.throwIfAborted();
            record.state = "active";
            record.failure = null;
            record.lastActivityAt = state.options.now();
            await state.save(record);
            return workspaceView(record);
        } catch (error) {
            await state.options.driver.stop(record).catch(() => {});
            await state.failed(record, "RECOVERY_REQUIRED");
            throw error;
        }
    });
}
