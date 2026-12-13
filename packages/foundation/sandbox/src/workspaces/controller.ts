import type { WorkspaceBridge, WorkspaceIdentity, WorkspaceOptions } from "../interfaces/Workspace";
import { WorkspaceState } from "./state";
import { workspaceKey, workspaceView } from "./records";
import {
    createWorkspace,
    removeWorkspace,
    resumeWorkspace,
    suspendWorkspace,
    cancelWorkspaceCreate,
    cancelWorkspaceTransition,
} from "./lifecycle";
import { executeWorkspace } from "./execute";
import { recoverWorkspace } from "./lifecycle";
export class WorkspaceController {
    private constructor(private readonly state: WorkspaceState) {}
    static async open(options: WorkspaceOptions) {
        const state = new WorkspaceState(options);
        await state.load();
        return new WorkspaceController(state);
    }
    get(identity: WorkspaceIdentity) {
        const view = workspaceView(this.state.published(identity));
        return { ...view, expiresAt: this.state.options.limits.retentionMilliseconds === 0 ? 0 : view.expiresAt };
    }
    async inspect(identity: WorkspaceIdentity) {
        this.state.assertHealthy();
        if (!this.state.committed.has(workspaceKey(identity))) {
            const retired = await this.state.options.store.retired?.(identity);
            this.state.assertHealthy();
            if (retired) {
                return workspaceView(retired);
            }
        }
        return this.get(identity);
    }
    sequence(identity: WorkspaceIdentity) {
        const record = this.state.published(identity);
        return {
            incarnation: record.incarnation,
            nextSequence: record.format === "workspace/v2" ? record.lastSequence + 1 : 1,
        };
    }
    status() {
        this.state.options.assertHeld();
        const retained = [...this.state.records.values()].filter((r) => r.state !== "deleted");
        return {
            ready: !this.state.stopping && !this.state.storageFailed,
            imageDigest: this.state.options.driver.imageDigest,
            active: retained.filter((r) => r.state !== "suspended").length,
            retained: retained.length,
            records: this.state.records.size,
            maximumRecords: 4096,
            maximumActive: this.state.options.limits.maximumActive,
            maximumWorkspaces: this.state.options.limits.maximumWorkspaces,
        };
    }
    list(owner: string, after: string | null, limit: number) {
        if (
            typeof owner !== "string" ||
            !owner ||
            owner.length > 1024 ||
            (after !== null && !/^[a-f0-9-]{36}$/u.test(after)) ||
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > 50
        ) {
            throw new Error("Invalid workspace metadata page");
        }
        this.state.assertHealthy();
        const rows = [...this.state.committed.values()]
            .filter((r) => r.owner === owner && r.state !== "deleted" && (!after || r.id > after))
            .sort((a, b) => a.id.localeCompare(b.id))
            .slice(0, limit + 1);
        return {
            items: rows.slice(0, limit).map((row) => {
                const view = workspaceView(row);
                return {
                    ...view,
                    expiresAt: this.state.options.limits.retentionMilliseconds === 0 ? 0 : view.expiresAt,
                };
            }),
            nextCursor: rows.length > limit ? rows[limit - 1]!.id : null,
        };
    }
    create(identity: WorkspaceIdentity, signal: AbortSignal) {
        return createWorkspace(this.state, identity, signal);
    }
    cancelCreate(identity: WorkspaceIdentity) {
        return cancelWorkspaceCreate(this.state, identity);
    }
    cancelTransition(identity: WorkspaceIdentity, kind: "resume" | "recover", incarnation: number) {
        return cancelWorkspaceTransition(this.state, identity, kind, incarnation);
    }
    suspend(identity: WorkspaceIdentity, incarnation: number, signal: AbortSignal) {
        return suspendWorkspace(this.state, identity, incarnation, signal);
    }
    resume(identity: WorkspaceIdentity, incarnation: number, signal: AbortSignal) {
        return resumeWorkspace(this.state, identity, incarnation, signal);
    }
    recover(
        identity: WorkspaceIdentity,
        incarnation: number,
        revision: number,
        acknowledgeMemoryLoss: boolean,
        signal: AbortSignal,
    ) {
        return recoverWorkspace(this.state, identity, incarnation, revision, acknowledgeMemoryLoss, signal);
    }
    remove(identity: WorkspaceIdentity, incarnation: number, expectedRevision: number) {
        return removeWorkspace(this.state, identity, incarnation, expectedRevision);
    }
    execute(
        identity: WorkspaceIdentity,
        incarnation: number,
        id: string,
        code: string,
        bridge: WorkspaceBridge,
        signal: AbortSignal,
        beforeDispatch?: () => Promise<void>,
        sequence?: number,
    ) {
        return executeWorkspace(this.state, identity, incarnation, id, code, bridge, signal, beforeDispatch, sequence);
    }
    async tick(signal: AbortSignal) {
        if (this.state.storageFailed) {
            return;
        }
        const now = this.state.options.now();
        const candidates = [...this.state.records.values()]
            .filter(
                (r) =>
                    !this.state.busy.has(workspaceKey(r)) &&
                    ((r.state === "active" && now - r.lastActivityAt >= this.state.options.limits.idleMilliseconds) ||
                        (r.state === "suspended" &&
                            this.state.options.limits.retentionMilliseconds !== 0 &&
                            r.expiresAt !== 0 &&
                            now >= r.expiresAt)),
            )
            .slice(0, 2);
        const results = await Promise.allSettled(
            candidates.map((r) =>
                r.state === "active"
                    ? this.suspend(r, r.incarnation, signal)
                    : this.remove(r, r.incarnation, r.revision),
            ),
        );
        const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
        if (failures.length) {
            throw new AggregateError(
                failures.map((r) => r.reason),
                "Workspace reconciliation failed",
            );
        }
    }
    async close(signal: AbortSignal) {
        if (this.state.busy.size) {
            this.state.stopping = true;
            const stops = await Promise.allSettled(
                [...this.state.records.values()]
                    .filter((record) => record.state !== "suspended" && record.state !== "deleted")
                    .map((record) => this.state.options.driver.stop({ ...record, state: "failed" })),
            );
            throw new AggregateError(
                stops
                    .filter((result): result is PromiseRejectedResult => result.status === "rejected")
                    .map((result) => result.reason),
                "Interrupted worker shutdown requires recovery",
            );
        }
        const failures: unknown[] = [];
        for (const record of this.state.records.values()) {
            try {
                if (record.state === "active") {
                    await this.suspend(record, record.incarnation, signal);
                }
            } catch (error) {
                failures.push(error);
            } finally {
                if (record.state !== "suspended" && record.state !== "deleted") {
                    try {
                        await this.state.options.driver.stop(
                            this.state.storageFailed ? { ...record, state: "failed" } : record,
                        );
                    } catch (error) {
                        failures.push(error);
                    }
                }
            }
        }
        this.state.stopping = true;
        if (failures.length) {
            throw new AggregateError(failures, "Workspace shutdown requires recovery");
        }
    }
}
