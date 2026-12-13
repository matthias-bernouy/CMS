import type { WorkspaceIdentity, WorkspaceOptions, WorkspaceRecord } from "../interfaces/Workspace";
import { parseWorkspaceRecord, workspaceKey } from "./records";
export class WorkspaceFault extends Error {
    constructor(
        readonly code:
            | "NOT_FOUND"
            | "BUSY"
            | "QUOTA_EXCEEDED"
            | "STALE_TARGET"
            | "INVALID_INPUT"
            | "RECOVERY_REQUIRED"
            | "RESULT_EXPIRED",
        message = code,
    ) {
        super(message);
    }
}
/** A definite guest-language failure, unlike a lost execution acknowledgement. */
export class WorkspaceGuestFault extends Error {
    constructor(
        message: string,
        readonly output: string,
    ) {
        super(message);
    }
}
export class WorkspaceState {
    readonly records = new Map<string, WorkspaceRecord>();
    readonly busy = new Set<string>();
    readonly committed = new Map<string, WorkspaceRecord>();
    storageFailed = false;
    private fencing: Promise<void> | undefined;
    stopping = false;
    constructor(readonly options: WorkspaceOptions) {
        const l = options.limits;
        if (
            !/^sha256:[a-f0-9]{64}$/u.test(options.driver.imageDigest) ||
            Object.entries(l).some(
                ([key, n]) => !Number.isSafeInteger(n) || n < (key === "retentionMilliseconds" ? 0 : 1),
            ) ||
            l.maximumWorkspaces > 64 ||
            l.maximumActive > l.maximumWorkspaces ||
            l.maximumPerOwner > l.maximumWorkspaces ||
            l.maximumActivePerOwner > l.maximumActive ||
            l.maximumExecutions > 4096 ||
            l.maximumOutputBytes > 65536 ||
            l.idleMilliseconds > 900000 ||
            l.retentionMilliseconds > 90 * 86400000
        ) {
            throw new WorkspaceFault("INVALID_INPUT");
        }
    }
    async load() {
        this.options.assertHeld();
        const rows = await this.options.store.load();
        if (rows.length > 4096) {
            throw new WorkspaceFault("QUOTA_EXCEEDED");
        }
        for (const value of rows) {
            const record = parseWorkspaceRecord(value),
                key = workspaceKey(record);
            if (this.records.has(key) || record.imageDigest !== this.options.driver.imageDigest) {
                throw new WorkspaceFault("RECOVERY_REQUIRED");
            }
            this.records.set(key, record);
            this.committed.set(key, structuredClone(record));
            if (!["suspended", "deleted", "failed"].includes(record.state)) {
                record.state = "failed";
                record.failure = "HOST_RESTART_REQUIRES_RECOVERY";
                for (const receipt of record.executions) {
                    if (receipt.state === "running") {
                        receipt.state = "uncertain";
                    }
                }
                await this.save(record);
            }
        }
    }
    assertHealthy() {
        this.options.assertHeld();
        if (this.storageFailed) {
            throw new WorkspaceFault("RECOVERY_REQUIRED");
        }
        if (this.stopping) {
            throw new WorkspaceFault("BUSY");
        }
    }
    published(identity: WorkspaceIdentity) {
        this.assertHealthy();
        const key = workspaceKey(identity),
            record = this.committed.get(key);
        if (!record) {
            throw new WorkspaceFault(this.busy.has(key) ? "BUSY" : "NOT_FOUND");
        }
        return record;
    }
    get(identity: WorkspaceIdentity) {
        this.assertHealthy();
        const record = this.records.get(workspaceKey(identity));
        if (!record) {
            throw new WorkspaceFault("NOT_FOUND");
        }
        return record;
    }
    async run<T>(identity: WorkspaceIdentity, action: () => Promise<T>): Promise<T> {
        this.assertHealthy();
        const key = workspaceKey(identity);
        if (this.stopping || this.busy.has(key)) {
            throw new WorkspaceFault("BUSY");
        }
        this.busy.add(key);
        try {
            return await action();
        } finally {
            this.busy.delete(key);
        }
    }
    admit(owner: string) {
        const all = [...this.records.values()].filter((r) => r.state !== "deleted");
        const active = all.filter((r) => r.state !== "suspended");
        const l = this.options.limits;
        if (
            active.length >= l.maximumActive ||
            active.filter((r) => r.owner === owner).length >= l.maximumActivePerOwner
        ) {
            throw new WorkspaceFault("QUOTA_EXCEEDED");
        }
    }
    async save(record: WorkspaceRecord) {
        this.assertHealthy();
        record.revision++;
        try {
            await this.options.store.save(structuredClone(record));
            this.assertHealthy();
            const key = workspaceKey(record);
            if (record.state === "deleted" && this.options.store.retired) {
                this.records.delete(key);
                this.committed.delete(key);
            } else {
                this.committed.set(key, structuredClone(record));
            }
        } catch (error) {
            // An fsync failure can follow a successful rename. Only restart may resolve the durable state.
            this.storageFailed = true;
            this.fencing ??= Promise.allSettled(
                [...this.records.values()]
                    .filter((item) => item.state !== "suspended" && item.state !== "deleted")
                    .map((item) => this.options.driver.stop({ ...item, state: "failed" })),
            ).then(() => {});
            await this.fencing;
            throw error;
        }
    }
    async failed(record: WorkspaceRecord, code: string) {
        this.assertHealthy();
        record.state = "failed";
        record.failure = code;
        await this.save(record);
    }
}
