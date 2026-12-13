import { SandboxWorkspaceError } from "../core/workspaces";
import { PoolState } from "./state";
import { create, transition } from "./lifecycle";
import { reconcile } from "./reconcile";
import type { SandboxWorkspaceBackend } from "../interfaces/Workspaces";
import type { WorkspacePoolOptions } from "../interfaces/WorkspacePool";
export class WorkspacePool implements SandboxWorkspaceBackend {
    private readonly state: PoolState;
    constructor(options: WorkspacePoolOptions) {
        this.state = new PoolState(options);
    }
    async reconcile(signal: AbortSignal) {
        const all = (await this.state.read()).entries;
        const archive = this.state.options.store.retired;
        const entries = all.filter((e) => e.view?.state !== "deleted" || e.compute || e.operation);
        // Persist immutable identity fences before removing them from the hot CAS document.
        if (archive && all.length > entries.length) {
            const retired = new Set<string>();
            for (const item of all) {
                if (item.view?.state === "deleted" && !item.compute && !item.operation) {
                    signal.throwIfAborted();
                    await archive.put(item);
                    retired.add(item.id);
                    if (retired.size === 32) {
                        break;
                    }
                }
            }
            await this.state.change((state) => {
                state.entries = state.entries.filter(
                    (e) => !retired.has(e.id) || e.view?.state !== "deleted" || !!e.compute || !!e.operation,
                );
            });
        }
        for (const entry of entries) {
            try {
                await reconcile(this.state, entry.owner, entry.id, signal);
            } catch {
                signal.throwIfAborted();
            }
        }
    }
    async create(...args: Parameters<SandboxWorkspaceBackend["create"]>) {
        await this.reconcile(args[2]);
        return create(this.state, ...args);
    }
    async get(owner: string, id: string, signal: AbortSignal) {
        return reconcile(this.state, owner, id, signal);
    }
    async sequence(owner: string, id: string, signal: AbortSignal) {
        const entry = await this.state.get(owner, id),
            worker = this.state.options.workers;
        if (!worker.sequence) {
            throw new SandboxWorkspaceError("CORE_UNAVAILABLE");
        }
        return worker.sequence(entry, signal);
    }
    async list(owner: string, cursor: string | null, limit: number, signal: AbortSignal) {
        if (
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > 50 ||
            (cursor !== null && !/^[a-f0-9-]{36}$/u.test(cursor))
        ) {
            throw new SandboxWorkspaceError("INVALID_INPUT");
        }
        const entries = (await this.state.read()).entries
            .filter((e) => e.owner === owner && e.view?.state !== "deleted" && (!cursor || e.id > cursor))
            .sort((a, b) => a.id.localeCompare(b.id));
        const items = [];
        for (const entry of entries.slice(0, limit)) {
            items.push(await this.get(owner, entry.id, signal));
        }
        return { items, nextCursor: entries.length > limit ? entries[limit - 1]!.id : null };
    }
    suspend(...args: Parameters<SandboxWorkspaceBackend["suspend"]>) {
        return transition(this.state, args[0], args[1], "suspend", args[2]);
    }
    async resume(...args: Parameters<SandboxWorkspaceBackend["resume"]>) {
        await this.reconcile(args[2]);
        return transition(this.state, args[0], args[1], "resume", args[2]);
    }
    recover(...args: Parameters<SandboxWorkspaceBackend["recover"]>) {
        return transition(this.state, args[0], args[1], "recover", args[2]);
    }
    remove(...args: Parameters<SandboxWorkspaceBackend["remove"]>) {
        return transition(this.state, args[0], args[1], "remove", args[2]);
    }
    async execute(...args: Parameters<SandboxWorkspaceBackend["execute"]>) {
        const entry = await this.state.get(args[0], args[1].workspaceId);
        if (!(await this.state.read()).enabled) {
            throw new SandboxWorkspaceError("FORBIDDEN");
        }
        if (
            entry.operation ||
            !entry.compute ||
            entry.view?.state !== "active" ||
            entry.view.incarnation !== args[1].expectedIncarnation
        ) {
            throw new SandboxWorkspaceError("STALE_TARGET");
        }
        return this.state.options.workers.execute(entry, args[1], args[2], args[3]);
    }
}
