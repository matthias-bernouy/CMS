import { WorkspacePool } from "../src/pool/backend";
import type { SandboxWorkspace } from "../src/interfaces/Workspaces";
import type { WorkspacePoolState, WorkspacePoolOptions, WorkspaceAllocation } from "../src/interfaces/WorkspacePool";
export function poolFixture() {
    let state: WorkspacePoolState | null = {
        format: "workspace-pool/v1",
        revision: 1,
        enabled: true,
        maximumWorkspaces: 2,
        maximumActive: 1,
        entries: [],
    };
    const records = new Map<string, SandboxWorkspace>(),
        effects: string[] = [],
        charges = new Set<string>();
    let fenceAvailable = true;
    let reachable = true,
        resumeAcknowledged = true;
    const node = {
        nodeId: "node-a",
        imageDigest: `sha256:${"a".repeat(64)}`,
        resources: { cpus: 2, hostMemoryMiB: 384, guestMemoryMiB: 256, diskBytes: 64 * 1024 ** 2 },
    };
    const key = (entry: WorkspaceAllocation) => JSON.stringify([entry.owner, entry.id]);
    const get = (entry: WorkspaceAllocation) => {
        if (!reachable) {
            throw new Error("Unavailable");
        }
        const value = records.get(key(entry));
        if (!value) {
            throw new Error("Missing");
        }
        return structuredClone(value);
    };
    const retired = new Map<string, WorkspaceAllocation>();
    const options: WorkspacePoolOptions = {
        store: {
            retired: {
                get: async (id) => structuredClone(retired.get(id) ?? null),
                put: async (entry) => {
                    retired.set(entry.id, structuredClone(entry));
                },
            },
            read: async () => structuredClone(state),
            async replace(value, expected) {
                if (state?.revision !== expected) {
                    return false;
                }
                state = structuredClone(value);
                return true;
            },
        },
        accounting: {
            async holdPersistent(e) {
                charges.add(`storage:${e.id}`);
            },
            async holdCompute(e) {
                charges.add(`compute:${e.compute}`);
            },
            async releaseCompute(e) {
                charges.delete(`compute:${e.compute}`);
            },
            async releasePersistent(e) {
                charges.delete(`storage:${e.id}`);
            },
        },
        workers: {
            async cancelCreate(e) {
                if (!reachable) {
                    throw new Error("Unavailable");
                }
                if (records.has(key(e))) {
                    return get(e);
                }
                const v: SandboxWorkspace = {
                    id: e.id,
                    imageDigest: e.imageDigest,
                    revision: 1,
                    incarnation: 1,
                    state: "deleted",
                    createdAt: 1,
                    lastActivityAt: 1,
                    expiresAt: 1,
                    savedGeneration: 0,
                    snapshotBytes: 0,
                    failure: null,
                };
                records.set(key(e), v);
                return v;
            },
            async cancelTransition(e) {
                if (!fenceAvailable) {
                    throw new Error("Fencing unavailable");
                }
                const v = get(e);
                if (v.incarnation === e.operation!.incarnation && (v.state === "suspended" || v.state === "failed")) {
                    v.incarnation++;
                    v.revision++;
                    records.set(key(e), v);
                }
                return v;
            },
            async recover(e) {
                const v = get(e);
                v.state = "active";
                v.incarnation++;
                v.revision++;
                records.set(key(e), v);
                return v;
            },
            select: async () => node,
            async create(e) {
                if (!reachable) {
                    throw new Error("Unavailable");
                }
                if (!records.has(key(e))) {
                    effects.push(`create:${e.id}`);
                    records.set(key(e), {
                        id: e.id,
                        imageDigest: node.imageDigest,
                        revision: 2,
                        incarnation: 1,
                        state: "active",
                        createdAt: 1,
                        lastActivityAt: 1,
                        expiresAt: 86400000,
                        savedGeneration: 0,
                        snapshotBytes: 0,
                        failure: null,
                    });
                }
                return get(e);
            },
            get: async (e) => get(e),
            async suspend(e) {
                const v = get(e);
                if (v.incarnation !== e.operation!.incarnation) {
                    throw new Error("Stale");
                }
                v.state = "suspended";
                v.savedGeneration++;
                v.revision++;
                records.set(key(e), v);
                return v;
            },
            async resume(e) {
                const v = get(e);
                if (!resumeAcknowledged) {
                    throw new Error("Not dispatched");
                }
                if (v.incarnation !== e.operation!.incarnation) {
                    throw new Error("Stale");
                }
                v.incarnation++;
                v.revision++;
                v.state = "active";
                records.set(key(e), v);
                return v;
            },
            async remove(e) {
                const v = get(e);
                if (v.revision !== e.operation!.revision || v.incarnation !== e.operation!.incarnation) {
                    throw new Error("Stale");
                }
                v.revision++;
                v.state = "deleted";
                records.set(key(e), v);
                return v;
            },
            async execute(e) {
                get(e);
                effects.push(`execute:${e.id}`);
                return { output: "ok", error: null };
            },
        },
    };
    return {
        options,
        fenceAvailable: (value: boolean) => {
            fenceAvailable = value;
        },
        pool: new WorkspacePool(options),
        second: new WorkspacePool(options),
        records,
        effects,
        charges,
        state: () => structuredClone(state),
        setState: (value: WorkspacePoolState | null) => {
            state = value;
        },
        reachable: (value: boolean) => {
            reachable = value;
        },
        resumeAcknowledged: (value: boolean) => {
            resumeAcknowledged = value;
        },
    };
}
