import { createHash } from "node:crypto";
import type { WorkspaceIdentity, WorkspaceRecord, WorkspaceView } from "../interfaces/Workspace";
import { validateManifest } from "../snapshots/binding";
export function workspaceKey(identity: WorkspaceIdentity): string {
    if (
        !identity ||
        typeof identity.owner !== "string" ||
        !identity.owner ||
        identity.owner.length > 1024 ||
        typeof identity.id !== "string" ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(identity.id)
    ) {
        throw new Error("Invalid workspace identity");
    }
    return createHash("sha256")
        .update(JSON.stringify([identity.owner, identity.id]))
        .digest("hex");
}
export function workspaceView(record: WorkspaceRecord): WorkspaceView {
    const source =
        record.format === "workspace/v2"
            ? (() => {
                  const { lastSequence: _sequence, ...rest } = record;
                  return rest;
              })()
            : record;
    const { owner: _owner, format: _format, executions: _executions, snapshot, ...view } = source;
    return { ...view, savedGeneration: snapshot?.generation ?? 0, snapshotBytes: snapshot?.bytes ?? 0 };
}
export function parseWorkspaceRecord(value: unknown): WorkspaceRecord {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("Invalid workspace record");
    }
    const record = value as WorkspaceRecord;
    workspaceKey(record);
    const keys = [
        "owner",
        "id",
        "format",
        "imageDigest",
        "revision",
        "incarnation",
        "state",
        "createdAt",
        "lastActivityAt",
        "expiresAt",
        "snapshot",
        "failure",
        "executions",
    ];
    if (record.format === "workspace/v2") {
        keys.push("lastSequence");
    }
    if (
        Object.keys(record).length !== keys.length ||
        keys.some((key) => !Object.hasOwn(record, key)) ||
        !["workspace/v1", "workspace/v2"].includes(record.format) ||
        (record.format === "workspace/v2" && (!Number.isSafeInteger(record.lastSequence) || record.lastSequence < 0)) ||
        !/^sha256:[a-f0-9]{64}$/u.test(record.imageDigest) ||
        !["creating", "active", "suspending", "suspended", "resuming", "failed", "deleting", "deleted"].includes(
            record.state,
        ) ||
        [record.revision, record.incarnation].some((n) => !Number.isSafeInteger(n) || n < 1) ||
        [record.createdAt, record.lastActivityAt, record.expiresAt].some((n) => !Number.isSafeInteger(n) || n < 0) ||
        !(record.failure === null || (typeof record.failure === "string" && record.failure.length <= 256)) ||
        !Array.isArray(record.executions) ||
        record.executions.length > (record.format === "workspace/v2" ? 4160 : 4096)
    ) {
        throw new Error("Invalid workspace record fields");
    }
    const ids = new Set<string>();
    let retainedOutputs = 0;
    for (const execution of record.executions) {
        if (
            !execution ||
            Object.keys(execution).length !== (execution.sequence === undefined ? 5 : 6) ||
            (record.format === "workspace/v2" &&
                execution.sequence === undefined &&
                !["running", "uncertain"].includes(execution.state)) ||
            (execution.sequence !== undefined &&
                (record.format !== "workspace/v2" ||
                    !Number.isSafeInteger(execution.sequence) ||
                    execution.sequence < 1 ||
                    execution.sequence > record.lastSequence)) ||
            typeof execution.id !== "string" ||
            !/^[a-f0-9-]{36}$/u.test(execution.id) ||
            ids.has(execution.id) ||
            !/^[a-f0-9]{64}$/u.test(execution.digest) ||
            !["running", "completed", "uncertain", "refused"].includes(execution.state) ||
            !(
                execution.output === null ||
                (typeof execution.output === "string" && Buffer.byteLength(execution.output) <= 65536)
            ) ||
            !(execution.error === null || (typeof execution.error === "string" && execution.error.length <= 2048))
        ) {
            throw new Error("Invalid workspace execution receipt");
        }
        ids.add(execution.id);
        if (execution.output !== null) {
            retainedOutputs++;
        }
    }
    if (retainedOutputs > 1) {
        throw new Error("Workspace retains only its latest execution output");
    }
    if (
        record.snapshot !== null &&
        (!record.snapshot ||
            Object.keys(record.snapshot).length !== 4 ||
            !/^[a-f0-9-]{36}$/u.test(record.snapshot.id) ||
            !Number.isSafeInteger(record.snapshot.generation) ||
            record.snapshot.generation < 1 ||
            !Number.isSafeInteger(record.snapshot.bytes) ||
            record.snapshot.bytes < 0 ||
            !Array.isArray(record.snapshot.files) ||
            record.snapshot.files.length !== 3)
    ) {
        throw new Error("Invalid workspace snapshot record");
    }
    if (record.snapshot) {
        const kinds = ["memory", "state", "disk"] as const;
        for (let index = 0; index < kinds.length; index++) {
            validateManifest(
                record.snapshot.files[index]!,
                {
                    scopeId: record.owner,
                    environmentId: record.id,
                    snapshotId: record.snapshot.id,
                    generation: record.snapshot.generation,
                    imageDigest: record.imageDigest,
                    kind: kinds[index]!,
                },
                32 * 1024 ** 3,
            );
        }
        if (record.snapshot.bytes !== record.snapshot.files.reduce((sum, file) => sum + file.ciphertextBytes, 0)) {
            throw new Error("Workspace snapshot byte accounting mismatch");
        }
    }
    return structuredClone(record);
}
