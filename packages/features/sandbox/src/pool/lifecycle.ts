import { SandboxWorkspaceError } from "../core/workspaces";
import { reconcile } from "./reconcile";
import type { PoolState } from "./state";
import type { WorkspaceTarget } from "../interfaces/Workspaces";
export async function create(pool: PoolState, owner: string, id: string, signal: AbortSignal) {
    const stored = await pool.read(),
        existing = stored.entries.find((e) => e.id === id) ?? (await pool.options.store.retired?.get(id));
    if (existing && existing.owner !== owner) {
        throw new SandboxWorkspaceError("NOT_FOUND");
    }
    let entry = existing;
    if (!entry) {
        const node = await pool.options.workers.select(signal),
            compute = crypto.randomUUID();
        entry = await pool.change(async (state) => {
            if (state.entries.some((e) => e.id === id) || (await pool.options.store.retired?.get(id))) {
                throw new SandboxWorkspaceError("BUSY");
            }
            pool.admit(state);
            if (
                state.entries.length >= 1024 ||
                state.entries.filter((e) => e.view?.state !== "deleted").length >= state.maximumWorkspaces
            ) {
                throw new SandboxWorkspaceError("QUOTA_EXCEEDED");
            }
            const value = {
                ...node,
                owner,
                id,
                view: null,
                compute,
                operation: { kind: "create" as const, incarnation: 1, revision: 1 },
            };
            state.entries.push(value);
            return structuredClone(value);
        });
    }
    if (!entry.operation) {
        return entry.view!;
    }
    if (entry.operation.kind !== "create") {
        throw new SandboxWorkspaceError("BUSY");
    }
    try {
        await pool.options.accounting.holdPersistent(entry);
        await pool.options.accounting.holdCompute(entry);
        const current = await pool.get(owner, id);
        if (current.operation?.kind !== "create" || current.compute !== entry.compute) {
            throw new SandboxWorkspaceError("STALE_TARGET");
        }
        await pool.options.workers.create(entry, signal);
        return await reconcile(pool, owner, id, signal);
    } catch (error) {
        try {
            const cleanup = AbortSignal.timeout(10000),
                view = await pool.options.workers.cancelCreate(entry, cleanup);
            if (view.state === "deleted") {
                await pool.options.accounting.releaseCompute(entry);
                await pool.options.accounting.releasePersistent(entry);
            }
            await reconcile(pool, owner, id, cleanup);
        } catch {
            /* Missing physical evidence deliberately keeps reservations. */
        }
        throw error;
    }
}
export async function transition(
    pool: PoolState,
    owner: string,
    input: WorkspaceTarget & { expectedRevision?: number; acknowledgeMemoryLoss?: boolean },
    kind: "resume" | "suspend" | "remove" | "recover",
    signal: AbortSignal,
) {
    if (kind === "recover" && input.acknowledgeMemoryLoss !== true) {
        throw new SandboxWorkspaceError("INVALID_INPUT");
    }
    if (kind === "remove") {
        const current = await pool.get(owner, input.workspaceId);
        if (current.view?.state === "deleted" && !current.operation && !current.compute) {
            if (current.view.incarnation !== input.expectedIncarnation) {
                throw new SandboxWorkspaceError("STALE_TARGET");
            }
            return current.view;
        }
    }
    const entry = await pool.change((state) => {
        const value = pool.owned(state, owner, input.workspaceId);
        if (value.operation) {
            if (
                value.operation.kind !== kind ||
                value.operation.incarnation !== input.expectedIncarnation ||
                (["remove", "recover"].includes(kind) && value.operation.revision !== input.expectedRevision)
            ) {
                throw new SandboxWorkspaceError("BUSY");
            }
            return structuredClone(value);
        }
        if (
            !value.view ||
            value.view.incarnation !== input.expectedIncarnation ||
            (kind === "remove" && value.view.revision !== input.expectedRevision && value.view.state !== "deleted")
        ) {
            throw new SandboxWorkspaceError("STALE_TARGET");
        }
        if (kind === "recover") {
            if (
                input.acknowledgeMemoryLoss !== true ||
                input.expectedRevision !== value.view.revision ||
                value.view.state !== "failed"
            ) {
                throw new SandboxWorkspaceError("STALE_TARGET");
            }
            if (!state.enabled) {
                throw new SandboxWorkspaceError("FORBIDDEN");
            }
            if (!value.compute) {
                pool.admit(state);
                value.compute = crypto.randomUUID();
            }
        }
        if (kind === "resume" && value.view.state === "suspended") {
            if (value.compute) {
                throw new SandboxWorkspaceError("BUSY");
            }
            pool.admit(state);
            value.compute = crypto.randomUUID();
        } else if (kind === "resume" && value.view.state !== "active") {
            throw new SandboxWorkspaceError("RECOVERY_REQUIRED");
        }
        value.operation = {
            kind,
            incarnation: input.expectedIncarnation,
            revision: input.expectedRevision ?? value.view.revision,
        };
        return structuredClone(value);
    });
    try {
        if (kind === "resume") {
            if (entry.view?.state === "active") {
                // Idempotent active resume is already a confirmed postcondition.
                await pool.change((state) => {
                    pool.owned(state, owner, entry.id).operation = null;
                });
                return entry.view;
            }
            await pool.options.accounting.holdCompute(entry);
        }
        if (kind === "recover") {
            await pool.options.accounting.holdCompute(entry);
        }
        await pool.options.workers[kind](entry, signal);
        return await reconcile(pool, owner, entry.id, signal);
    } catch (error) {
        if (kind === "resume" || kind === "recover") {
            try {
                const cleanup = AbortSignal.timeout(10000),
                    view = await pool.options.workers.cancelTransition(entry, cleanup);
                if (
                    (view.state === "suspended" && view.incarnation > entry.operation!.incarnation) ||
                    view.state === "deleted"
                ) {
                    await pool.options.accounting.releaseCompute(entry);
                }
                await reconcile(pool, owner, entry.id, cleanup);
            } catch {
                /* No fencing evidence means the compute reservation remains held. */
            }
        } else {
            await reconcile(pool, owner, entry.id, AbortSignal.timeout(10000)).catch(() => {});
        }
        throw error;
    }
}
