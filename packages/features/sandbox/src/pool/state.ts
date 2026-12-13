import { z } from "@bernouy/ulvia-sdk";
import { workspaceView } from "../capabilities/workspaceSchema";
import { SandboxWorkspaceError } from "../core/workspaces";
import type { WorkspacePoolState, WorkspacePoolOptions, WorkspaceAllocation } from "../interfaces/WorkspacePool";
const integer = z.int().min(1).max(Number.MAX_SAFE_INTEGER);
const id = z.uuid();
const entry = z.strictObject({
    owner: z.string().min(1).max(512),
    id,
    nodeId: z.string().min(1).max(128),
    imageDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
    resources: z.strictObject({
        cpus: integer.max(8),
        hostMemoryMiB: integer.max(12288),
        guestMemoryMiB: integer.max(8192),
        diskBytes: integer.max(16 * 1024 ** 3),
    }),
    view: workspaceView.nullable(),
    compute: id.nullable(),
    operation: z
        .strictObject({
            kind: z.enum(["create", "resume", "suspend", "remove", "recover"]),
            incarnation: integer,
            revision: integer,
        })
        .nullable(),
});
const schema = z.strictObject({
    format: z.literal("workspace-pool/v1"),
    revision: integer,
    enabled: z.boolean(),
    maximumWorkspaces: integer.max(16),
    maximumActive: integer.max(4),
    entries: z.array(entry).max(1024),
});
export function parseWorkspacePool(value: unknown): WorkspacePoolState {
    const state = schema.parse(value);
    if (
        state.maximumActive > state.maximumWorkspaces ||
        new Set(state.entries.map((e) => e.id)).size !== state.entries.length ||
        state.entries.some((e) => e.view && (e.view.id !== e.id || e.view.imageDigest !== e.imageDigest))
    ) {
        throw new Error("Invalid workspace allocation binding");
    }
    return state;
}
export class PoolState {
    constructor(readonly options: WorkspacePoolOptions) {}
    async read() {
        const value = await this.options.store.read();
        if (!value) {
            throw new SandboxWorkspaceError("CORE_UNAVAILABLE", "Cluster workspace allocation is missing");
        }
        return parseWorkspacePool(value);
    }
    async change<T>(mutate: (state: WorkspacePoolState) => T | Promise<T>): Promise<T> {
        for (let attempt = 0; attempt < 8; attempt++) {
            const state = await this.read(),
                expected = state.revision;
            const result = await mutate(state);
            state.revision++;
            if (await this.options.store.replace(parseWorkspacePool(state), expected)) {
                return result;
            }
        }
        throw new SandboxWorkspaceError("BUSY");
    }
    owned(state: WorkspacePoolState, owner: string, id: string): WorkspaceAllocation {
        const entry = state.entries.find((e) => e.id === id && e.owner === owner);
        if (!entry) {
            throw new SandboxWorkspaceError("NOT_FOUND");
        }
        return entry;
    }
    async get(owner: string, id: string) {
        const state = await this.read();
        if (!state.entries.some((entry) => entry.id === id)) {
            const retired = await this.options.store.retired?.get(id);
            if (retired && retired.owner === owner) {
                return retired;
            }
        }
        return this.owned(state, owner, id);
    }
    admit(state: WorkspacePoolState) {
        if (!state.enabled) {
            throw new SandboxWorkspaceError("FORBIDDEN", "Cluster workspace allocation is disabled");
        }
        if (state.entries.filter((e) => e.compute).length >= state.maximumActive) {
            throw new SandboxWorkspaceError("QUOTA_EXCEEDED");
        }
    }
}
