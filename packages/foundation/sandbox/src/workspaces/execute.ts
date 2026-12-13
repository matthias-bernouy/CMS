import { createHash } from "node:crypto";
import type { WorkspaceBridge, WorkspaceIdentity, WorkspaceExecution } from "../interfaces/Workspace";
import { WorkspaceFault, WorkspaceGuestFault } from "./state";
import type { WorkspaceState } from "./state";
import { workspaceKey } from "./records";
export async function executeWorkspace(
    state: WorkspaceState,
    identity: WorkspaceIdentity,
    incarnation: number,
    id: string,
    code: string,
    bridge: WorkspaceBridge,
    signal: AbortSignal,
    beforeDispatch?: () => Promise<void>,
    sequence?: number,
) {
    if (
        typeof id !== "string" ||
        !/^[a-f0-9-]{36}$/u.test(id) ||
        typeof code !== "string" ||
        !code ||
        Buffer.byteLength(code) > 65536
    ) {
        throw new WorkspaceFault("INVALID_INPUT");
    }
    return state.run(identity, async () => {
        let record = state.get(identity);
        if (record.incarnation !== incarnation) {
            throw new WorkspaceFault("STALE_TARGET");
        }
        if (record.state !== "active") {
            throw new WorkspaceFault("RECOVERY_REQUIRED");
        }
        if (sequence !== undefined && (!Number.isSafeInteger(sequence) || sequence < 1)) {
            throw new WorkspaceFault("INVALID_INPUT");
        }
        if (record.format === "workspace/v2" && sequence === undefined) {
            throw new WorkspaceFault("INVALID_INPUT");
        }
        if (record.format === "workspace/v1" && sequence !== undefined) {
            if (sequence !== 1) {
                throw new WorkspaceFault("STALE_TARGET");
            }
            // Explicit opt-in retires only known old receipts. Unknown receipts remain pinned and non-executable.
            record = {
                ...record,
                format: "workspace/v2",
                lastSequence: 0,
                executions: record.executions.filter((item) => ["running", "uncertain"].includes(item.state)),
            };
        }
        const digest = createHash("sha256").update(code).digest("hex");
        const previous = record.executions.find((item) => item.id === id);
        if (previous) {
            if (previous.sequence !== sequence) {
                throw new WorkspaceFault("STALE_TARGET");
            }
            if (previous.digest !== digest) {
                throw new WorkspaceFault("STALE_TARGET");
            }
            if (previous.state === "refused") {
                throw new WorkspaceFault("INVALID_INPUT");
            }
            if (previous.state !== "completed") {
                throw new WorkspaceFault("RECOVERY_REQUIRED");
            }
            if (previous.output === null) {
                throw new WorkspaceFault("RESULT_EXPIRED");
            }
            return { output: previous.output, error: previous.error };
        }
        if (record.format === "workspace/v2") {
            if (sequence! <= record.lastSequence) {
                throw new WorkspaceFault("RESULT_EXPIRED");
            }
            if (sequence !== record.lastSequence + 1) {
                throw new WorkspaceFault("STALE_TARGET");
            }
        }
        if (record.format === "workspace/v1" && record.executions.length >= state.options.limits.maximumExecutions) {
            throw new WorkspaceFault("QUOTA_EXCEEDED");
        }
        signal.throwIfAborted();
        for (const receipt of record.executions) {
            receipt.output = null;
            receipt.error = null;
        }
        const receipt: WorkspaceExecution = {
            id,
            digest,
            state: "running",
            output: null,
            error: null,
            ...(sequence === undefined ? {} : { sequence }),
        };
        if (record.format === "workspace/v2") {
            record.executions = record.executions.filter(
                (item) =>
                    ["running", "uncertain"].includes(item.state) ||
                    (item.sequence !== undefined && item.sequence > record.lastSequence - 63),
            );
            record.lastSequence = sequence!;
        }
        record.executions.push(receipt);
        record.lastActivityAt = state.options.now();
        let dispatched = false;
        try {
            await state.save(record);
            state.records.set(workspaceKey(identity), record);
            await beforeDispatch?.();
            signal.throwIfAborted();
            state.assertHealthy();
            dispatched = true;
            let output: string;
            try {
                output = await state.options.driver.execute(
                    record,
                    id,
                    code,
                    async (method, args) => {
                        state.assertHealthy();
                        signal.throwIfAborted();
                        if (record.state !== "active" || receipt.state !== "running") {
                            throw new WorkspaceFault("STALE_TARGET");
                        }
                        return bridge(method, args);
                    },
                    signal,
                );
            } catch (error) {
                if (!(error instanceof WorkspaceGuestFault)) {
                    throw error;
                }
                output = error.output;
                receipt.error = error.message.slice(0, 2048);
            }
            signal.throwIfAborted();
            const maximum = state.options.limits.maximumOutputBytes;
            const bytes = Buffer.from(output);
            receipt.output =
                bytes.length > maximum
                    ? bytes.subarray(0, maximum - 64).toString("utf8") + "\n[Execution output truncated.]"
                    : output;
            receipt.state = "completed";
            record.lastActivityAt = state.options.now();
            record.expiresAt =
                state.options.limits.retentionMilliseconds === 0
                    ? 0
                    : state.options.now() + state.options.limits.retentionMilliseconds;
            await state.save(record);
            return { output: receipt.output, error: receipt.error };
        } catch (error) {
            if (state.storageFailed) {
                throw error;
            }
            receipt.state = dispatched ? "uncertain" : "refused";
            if (dispatched) {
                await state.options.driver.stop(record).catch(() => {});
                await state.failed(record, "EXECUTION_OUTCOME_REQUIRES_RECOVERY");
            } else {
                await state.save(record);
            }
            throw error;
        }
    });
}
