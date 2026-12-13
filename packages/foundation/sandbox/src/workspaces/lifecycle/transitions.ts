import type { WorkspaceIdentity } from "../../interfaces/Workspace";
import { workspaceView } from "../records";
import { WorkspaceFault } from "../state";
import type { WorkspaceState } from "../state";
export async function suspendWorkspace(
    state: WorkspaceState,
    identity: WorkspaceIdentity,
    incarnation: number,
    signal: AbortSignal,
) {
    return state.run(identity, async () => {
        const record = state.get(identity);
        if (record.incarnation !== incarnation) {
            throw new WorkspaceFault("STALE_TARGET");
        }
        if (record.state === "suspended") {
            return workspaceView(record);
        }
        if (record.state !== "active") {
            throw new WorkspaceFault("RECOVERY_REQUIRED");
        }
        signal.throwIfAborted();
        record.state = "suspending";
        await state.save(record);
        try {
            const snapshot = await state.options.driver.suspend(record, signal);
            record.snapshot = snapshot;
            // Commit the generation before terminating compute. A crash here requires reconciliation, never an old restore.
            await state.save(record);
            await state.options.driver.stop(record);
            record.state = "suspended";
            record.expiresAt =
                state.options.limits.retentionMilliseconds === 0
                    ? 0
                    : state.options.now() + state.options.limits.retentionMilliseconds;
            await state.save(record);
            return workspaceView(record);
        } catch (error) {
            await state.failed(record, "SUSPEND_REQUIRES_RECOVERY");
            throw error;
        }
    });
}
export async function resumeWorkspace(
    state: WorkspaceState,
    identity: WorkspaceIdentity,
    incarnation: number,
    signal: AbortSignal,
) {
    return state.run(identity, async () => {
        const record = state.get(identity);
        if (record.incarnation !== incarnation) {
            throw new WorkspaceFault("STALE_TARGET");
        }
        if (record.state === "active") {
            return workspaceView(record);
        }
        if (
            record.state !== "suspended" ||
            !record.snapshot ||
            (state.options.limits.retentionMilliseconds !== 0 &&
                record.expiresAt !== 0 &&
                record.expiresAt <= state.options.now())
        ) {
            throw new WorkspaceFault("RECOVERY_REQUIRED");
        }
        state.admit(record.owner);
        signal.throwIfAborted();
        record.incarnation++;
        record.state = "resuming";
        await state.save(record);
        try {
            await state.options.driver.open(record, signal);
            signal.throwIfAborted();
            record.state = "active";
            record.lastActivityAt = state.options.now();
            record.expiresAt =
                state.options.limits.retentionMilliseconds === 0
                    ? 0
                    : record.lastActivityAt + state.options.limits.retentionMilliseconds;
            await state.save(record);
            return workspaceView(record);
        } catch (error) {
            await state.options.driver.stop(record).catch(() => {});
            await state.failed(record, "RESUME_REQUIRES_RECOVERY");
            throw error;
        }
    });
}
export async function removeWorkspace(
    state: WorkspaceState,
    identity: WorkspaceIdentity,
    incarnation: number,
    expectedRevision: number,
) {
    return state.run(identity, async () => {
        const record = (await state.options.store.retired?.(identity)) ?? state.get(identity);
        if (record.incarnation !== incarnation) {
            throw new WorkspaceFault("STALE_TARGET");
        }
        if (record.state === "deleted") {
            return workspaceView(record);
        }
        if (record.revision !== expectedRevision) {
            throw new WorkspaceFault("STALE_TARGET");
        }
        record.state = "deleting";
        await state.save(record);
        try {
            await state.options.driver.stop(record);
            await state.options.driver.remove(record);
            record.state = "deleted";
            record.snapshot = null;
            record.executions = [];
            record.failure = null;
            await state.save(record);
            return workspaceView(record);
        } catch (error) {
            await state.failed(record, "DELETE_REQUIRES_RECOVERY");
            throw error;
        }
    });
}
