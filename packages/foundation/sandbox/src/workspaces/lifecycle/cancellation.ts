import type { WorkspaceIdentity, WorkspaceRecord } from "../../interfaces/Workspace";
import { workspaceKey, workspaceView } from "../records";
import { WorkspaceFault } from "../state";
import type { WorkspaceState } from "../state";
export function cancelWorkspaceCreate(state: WorkspaceState, identity: WorkspaceIdentity) {
    return state.run(identity, async () => {
        const key = workspaceKey(identity),
            previous = state.records.get(key) ?? (await state.options.store.retired?.(identity));
        if (previous) {
            return workspaceView(previous);
        }
        if (state.records.size >= 4096) {
            throw new WorkspaceFault("QUOTA_EXCEEDED");
        }
        const now = state.options.now();
        const record: WorkspaceRecord = {
            ...identity,
            format: "workspace/v1",
            imageDigest: state.options.driver.imageDigest,
            revision: 1,
            incarnation: 1,
            state: "deleted",
            createdAt: now,
            lastActivityAt: now,
            expiresAt: now,
            snapshot: null,
            failure: null,
            executions: [],
        };
        state.records.set(key, record);
        await state.save(record);
        return workspaceView(record);
    });
}
export function cancelWorkspaceTransition(
    state: WorkspaceState,
    identity: WorkspaceIdentity,
    kind: "resume" | "recover",
    incarnation: number,
) {
    return state.run(identity, async () => {
        const record = state.get(identity);
        if (record.incarnation < incarnation) {
            throw new WorkspaceFault("STALE_TARGET");
        }
        if (record.incarnation === incarnation && record.state === (kind === "resume" ? "suspended" : "failed")) {
            // Fence a delayed command before confirming that its admission can be retired.
            record.incarnation++;
            await state.save(record);
        }
        return workspaceView(record);
    });
}
