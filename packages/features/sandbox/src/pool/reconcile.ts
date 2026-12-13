import { SandboxWorkspaceError } from "../core/workspaces";
import type { WorkspaceAllocation } from "../interfaces/WorkspacePool";
import type { PoolState } from "./state";
function completed(entry: WorkspaceAllocation, view: NonNullable<WorkspaceAllocation["view"]>) {
    const operation = entry.operation;
    if (view.state === "deleted") {
        return true;
    }
    if (!operation) {
        return true;
    }
    if (
        view.state === "failed" &&
        view.incarnation >= operation.incarnation + (["resume", "recover"].includes(operation.kind) ? 1 : 0)
    ) {
        return true;
    }
    if (operation.kind === "remove") {
        return view.revision > operation.revision && view.state !== "deleting";
    }
    if (operation.kind === "suspend") {
        return view.state === "suspended" && view.incarnation === operation.incarnation;
    }
    return (
        view.incarnation >= operation.incarnation + (["resume", "recover"].includes(operation.kind) ? 1 : 0) &&
        (view.state === "active" || view.state === "suspended")
    );
}
/** Only authenticated postconditions release capacity. A stale pre-dispatch observation cannot settle an admission. */
export async function reconcile(pool: PoolState, owner: string, id: string, signal: AbortSignal) {
    let entry = await pool.get(owner, id);
    if (!entry.operation && !entry.compute && entry.view?.state === "deleted") {
        return entry.view;
    }
    const view = await pool.options.workers.get(entry, signal);
    if (view.id !== id || view.imageDigest !== entry.imageDigest) {
        throw new SandboxWorkspaceError("RECOVERY_REQUIRED");
    }
    if (
        !entry.operation &&
        entry.view?.revision === view.revision &&
        !((view.state === "suspended" || view.state === "deleted") && entry.compute)
    ) {
        return view;
    }
    if (!completed(entry, view)) {
        return view;
    }
    entry = await pool.change((state) => {
        const current = pool.owned(state, owner, id);
        if (
            JSON.stringify(current.operation) !== JSON.stringify(entry.operation) ||
            current.compute !== entry.compute ||
            (current.view?.revision ?? 0) > view.revision
        ) {
            throw new SandboxWorkspaceError("BUSY");
        }
        current.view = view;
        // Keep the operation guard until accounting settlement is durable and repeatable.
        return structuredClone(current);
    });
    if (view.state === "suspended" || view.state === "deleted") {
        if (entry.compute) {
            await pool.options.accounting.releaseCompute(entry);
        }
    }
    if (view.state === "deleted") {
        await pool.options.accounting.releasePersistent(entry);
    }
    await pool.change((state) => {
        const current = pool.owned(state, owner, id);
        if (
            current.compute !== entry.compute ||
            JSON.stringify(current.operation) !== JSON.stringify(entry.operation) ||
            current.view?.revision !== entry.view?.revision
        ) {
            throw new SandboxWorkspaceError("BUSY");
        }
        if (view.state === "suspended" || view.state === "deleted") {
            current.compute = null;
        }
        current.operation = null;
    });
    return view;
}
