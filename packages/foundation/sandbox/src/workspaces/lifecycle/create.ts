import type { WorkspaceIdentity, WorkspaceRecord } from "../../interfaces/Workspace";
import { workspaceKey, workspaceView } from "../records";
import { WorkspaceFault } from "../state";
import type { WorkspaceState } from "../state";
export async function createWorkspace(state: WorkspaceState, identity: WorkspaceIdentity, signal: AbortSignal) {
    return state.run(identity, async () => {
        const key = workspaceKey(identity),
            previous = state.records.get(key) ?? (await state.options.store.retired?.(identity));
        if (previous) {
            return workspaceView(previous);
        }
        const { driver, limits, now } = state.options;
        const alive = [...state.records.values()].filter((r) => r.state !== "deleted");
        if (
            state.records.size >= 4096 ||
            alive.length >= limits.maximumWorkspaces ||
            alive.filter((r) => r.owner === identity.owner).length >= limits.maximumPerOwner
        ) {
            throw new WorkspaceFault("QUOTA_EXCEEDED");
        }
        state.admit(identity.owner);
        signal.throwIfAborted();
        const record: WorkspaceRecord = {
            owner: identity.owner,
            id: identity.id,
            format: "workspace/v1",
            imageDigest: driver.imageDigest,
            revision: 1,
            incarnation: 1,
            state: "creating",
            createdAt: now(),
            lastActivityAt: now(),
            expiresAt: limits.retentionMilliseconds === 0 ? 0 : now() + limits.retentionMilliseconds,
            snapshot: null,
            failure: null,
            executions: [],
        };
        state.records.set(key, record);
        try {
            await state.save(record);
            await driver.open(record, signal);
            signal.throwIfAborted();
            record.state = "active";
            await state.save(record);
            return workspaceView(record);
        } catch (error) {
            await driver.stop(record).catch(() => {});
            await state.failed(record, "CREATE_REQUIRES_RECOVERY");
            throw error;
        }
    });
}
/** Durable cancellation fences a delayed create without deleting an existing workspace. */
