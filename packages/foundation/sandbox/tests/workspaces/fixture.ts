import type { WorkspaceDriver, WorkspaceOptions, WorkspaceRecord } from "../../src/exports/workspaces";
import { WorkspaceController, workspaceKey } from "../../src/exports/workspaces";
export const signal = () => AbortSignal.timeout(10000);
export const identity = (owner = "instance-a/provider-a") => ({ owner, id: crypto.randomUUID() });
export async function fixture() {
    let time = 1700000000000;
    const stored = new Map<string, WorkspaceRecord>();
    const live = new Set<string>();
    const calls = { opens: 0, executes: 0, suspends: 0, stops: 0, removes: 0 };
    const fail = { execute: false, snapshot: false, stop: false, persist: false };
    const driver: WorkspaceDriver = {
        imageDigest: `sha256:${"a".repeat(64)}`,
        async recover(record) {
            calls.opens++;
            live.add(workspaceKey(record));
        },
        async open(record) {
            calls.opens++;
            live.add(workspaceKey(record));
        },
        async execute(_record, _id, code, bridge) {
            calls.executes++;
            if (fail.execute) {
                throw new Error("Lost worker response");
            }
            return code === "bridge" ? JSON.stringify(await bridge("call", [])) : code;
        },
        async suspend(record) {
            calls.suspends++;
            if (fail.snapshot) {
                throw new Error("Disk full");
            }
            const snapshotId = crypto.randomUUID();
            const generation = (record.snapshot?.generation ?? 0) + 1;
            return {
                id: snapshotId,
                generation,
                bytes: 42,
                files: (["memory", "state", "disk"] as const).map((kind) => ({
                    version: 1 as const,
                    binding: {
                        scopeId: record.owner,
                        environmentId: record.id,
                        snapshotId,
                        generation,
                        imageDigest: record.imageDigest,
                        kind,
                    },
                    keyId: "test",
                    wrappedKey: "wrapped-key",
                    plaintextDigest: "0".repeat(64),
                    plaintextBytes: 14,
                    ciphertextBytes: 14,
                    iv: Buffer.alloc(12).toString("base64"),
                    tag: Buffer.alloc(16).toString("base64"),
                })),
            };
        },
        async stop(record) {
            calls.stops++;
            if (fail.stop) {
                throw new Error("Physical stop unknown");
            }
            live.delete(workspaceKey(record));
        },
        async remove() {
            calls.removes++;
        },
    };
    const options: WorkspaceOptions = {
        driver,
        now: () => time,
        assertHeld() {},
        limits: {
            maximumWorkspaces: 4,
            maximumActive: 2,
            maximumPerOwner: 2,
            maximumActivePerOwner: 1,
            maximumExecutions: 128,
            maximumOutputBytes: 65536,
            idleMilliseconds: 900000,
            retentionMilliseconds: 30 * 86400000,
        },
        store: {
            async load() {
                return [...stored.values()].map((record) => structuredClone(record));
            },
            async save(record) {
                if (fail.persist) {
                    throw new Error("Metadata fsync failed");
                }
                stored.set(workspaceKey(record), structuredClone(record));
            },
        },
    };
    return {
        controller: await WorkspaceController.open(options),
        options,
        calls,
        fail,
        stored,
        live,
        advance: (milliseconds: number) => {
            time += milliseconds;
        },
    };
}
