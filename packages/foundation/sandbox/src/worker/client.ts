import type { Socket } from "node:net";
import type { WorkspaceBridge, WorkspaceIdentity, WorkspaceView } from "../interfaces/Workspace";
import { WorkspaceFault } from "../workspaces/state";
import { workerChannel } from "./channel";
import { WorkspaceBridgeRefusal } from "./refusal";
export class WorkspaceWorkerClient {
    constructor(
        private readonly connect: (signal: AbortSignal) => Promise<Socket>,
        private target: { workerId: string; hostId: string; imageDigest: string } | null = null,
    ) {}
    pin(target: { workerId: string; hostId: string; imageDigest: string }) {
        this.target = { ...target };
    }
    private async call(
        action: string,
        input: unknown,
        signal: AbortSignal,
        bridge?: WorkspaceBridge,
        beforeDispatch?: () => Promise<void>,
    ): Promise<unknown> {
        signal.throwIfAborted();
        const socket = await this.connect(signal),
            channel = workerChannel(socket),
            requestId = crypto.randomUUID();
        const cancel = () => channel.close();
        signal.addEventListener("abort", cancel, { once: true });
        try {
            signal.throwIfAborted();
            await channel.send({ type: "request", version: 1, id: requestId, action, input, target: this.target });
            let admissionError: unknown;
            let admitted = false;
            for (;;) {
                const frame = await channel.next();
                if (frame.requestId !== requestId) {
                    throw new Error("Foreign worker response");
                }
                if (frame.type === "dispatch") {
                    if (
                        !["execute", "execute-sequenced"].includes(action) ||
                        admitted ||
                        Object.keys(frame).length !== 2
                    ) {
                        throw new Error("Invalid worker dispatch admission");
                    }
                    admitted = true;
                    try {
                        await beforeDispatch?.();
                        signal.throwIfAborted();
                    } catch (error) {
                        admissionError = error;
                    }
                    await channel.send({ type: "dispatch-result", requestId, allowed: admissionError === undefined });
                    continue;
                }
                if (frame.type === "result") {
                    if (admissionError !== undefined) {
                        throw admissionError;
                    }
                    if (frame.error !== null) {
                        const codes = [
                            "NOT_FOUND",
                            "BUSY",
                            "QUOTA_EXCEEDED",
                            "STALE_TARGET",
                            "INVALID_INPUT",
                            "RECOVERY_REQUIRED",
                            "RESULT_EXPIRED",
                        ] as const;
                        const code = codes.find((item) => item === frame.error);
                        if (code) {
                            throw new WorkspaceFault(code);
                        }
                        throw new Error("Worker operation requires inspection");
                    }
                    return frame.value;
                }
                if (
                    !admitted ||
                    frame.type !== "bridge" ||
                    !Number.isSafeInteger(frame.id) ||
                    typeof frame.method !== "string" ||
                    !Array.isArray(frame.args)
                ) {
                    throw new Error("Invalid worker bridge request");
                }
                signal.throwIfAborted();
                try {
                    if (!bridge) {
                        throw new Error("No current execution bridge");
                    }
                    const value = await bridge(frame.method, frame.args);
                    signal.throwIfAborted();
                    await channel.send({
                        type: "bridge-result",
                        requestId,
                        id: frame.id,
                        value: value ?? null,
                        error: null,
                    });
                } catch (error) {
                    await channel.send({
                        type: "bridge-result",
                        requestId,
                        id: frame.id,
                        value: null,
                        error:
                            error instanceof WorkspaceBridgeRefusal
                                ? error.message.slice(0, 8192)
                                : "Provider capability bridge refused",
                    });
                }
            }
        } finally {
            signal.removeEventListener("abort", cancel);
            channel.close();
        }
    }
    async get(identity: WorkspaceIdentity, signal: AbortSignal) {
        return (await this.call("get", { identity }, signal)) as WorkspaceView;
    }
    async sequence(identity: WorkspaceIdentity, signal: AbortSignal) {
        return (await this.call("sequence", { identity }, signal)) as { incarnation: number; nextSequence: number };
    }
    async status(signal: AbortSignal) {
        return (await this.call("status", {}, signal)) as Record<string, unknown>;
    }
    async create(identity: WorkspaceIdentity, signal: AbortSignal) {
        return (await this.call("create", { identity }, signal)) as WorkspaceView;
    }
    async createPinned(identity: WorkspaceIdentity, imageDigest: string, signal: AbortSignal) {
        return (await this.call("create-pinned", { identity, imageDigest }, signal)) as WorkspaceView;
    }
    async cancelCreate(identity: WorkspaceIdentity, signal: AbortSignal) {
        return (await this.call("cancel-create", { identity }, signal)) as WorkspaceView;
    }
    async cancelTransition(
        identity: WorkspaceIdentity,
        kind: "resume" | "recover",
        incarnation: number,
        signal: AbortSignal,
    ) {
        return (await this.call("cancel-transition", { identity, kind, incarnation }, signal)) as WorkspaceView;
    }
    async recover(identity: WorkspaceIdentity, incarnation: number, expectedRevision: number, signal: AbortSignal) {
        return (await this.call(
            "recover",
            { identity, incarnation, expectedRevision, acknowledgeMemoryLoss: true },
            signal,
        )) as WorkspaceView;
    }
    async list(owner: string, cursor: string | null, limit: number, signal: AbortSignal) {
        return (await this.call("list", { owner, cursor, limit }, signal)) as {
            items: WorkspaceView[];
            nextCursor: string | null;
        };
    }
    async suspend(identity: WorkspaceIdentity, incarnation: number, signal: AbortSignal) {
        return (await this.call("suspend", { identity, incarnation }, signal)) as WorkspaceView;
    }
    async resume(identity: WorkspaceIdentity, incarnation: number, signal: AbortSignal) {
        return (await this.call("resume", { identity, incarnation }, signal)) as WorkspaceView;
    }
    async remove(identity: WorkspaceIdentity, incarnation: number, expectedRevision: number, signal: AbortSignal) {
        return (await this.call("remove", { identity, incarnation, expectedRevision }, signal)) as WorkspaceView;
    }
    async execute(
        identity: WorkspaceIdentity,
        incarnation: number,
        executionId: string,
        code: string,
        bridge: WorkspaceBridge,
        signal: AbortSignal,
        beforeDispatch?: () => Promise<void>,
        sequence?: number,
    ) {
        return (await this.call(
            sequence === undefined ? "execute" : "execute-sequenced",
            { identity, incarnation, executionId, code, ...(sequence === undefined ? {} : { sequence }) },
            signal,
            bridge,
            beforeDispatch,
        )) as {
            output: string;
            error: string | null;
        };
    }
}
