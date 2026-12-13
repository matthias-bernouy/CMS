import { TaskRequestNotStarted } from "@bernouy/agent-runtime";
import type { AgentOptions } from "@bernouy/agents";
import type { TaskCheckpoint } from "@bernouy/agent-runtime";
import type { FileEntry } from "@earendil-works/pi-coding-agent";
import type { agentGateway } from "../../gateway";
import type { systemCalls } from "../../state/calls";
import type { PiState } from "./state";
import { capturePiState } from "./state";
import { PiChannel } from "./channel";
import type { PiProposal } from "./channel";
import { retainedPiEntries } from "../piProjection";
import { createPiSession } from "./factory";
import { piModelBridge } from "./model";
import { WorkspaceAdmissionRefused } from "../../workspace";
type Ports = Awaited<ReturnType<AgentOptions["ports"]>>;
export async function piAgentPorts(options: {
    base: Ports;
    state: PiState;
    save(): Promise<void>;
    record: Parameters<AgentOptions["ports"]>[0];
    signal: AbortSignal;
    calls: ReturnType<typeof systemCalls>;
    client: ReturnType<typeof agentGateway>;
    modelRef: string;
    newRun?: boolean;
    event(type: string, text: string): Promise<void>;
}): Promise<Ports> {
    const { state, save, signal, base, record } = options;
    const channel = new PiChannel();
    let created: Awaited<ReturnType<typeof createPiSession>> | undefined;
    let proposal: PiProposal | undefined;
    let running: Promise<void> | undefined;
    let closed = false;
    let progress = "Executing JavaScript in the workspace";
    const snapshot = () => {
        if (created) {
            capturePiState(state, created.manager);
        }
    };
    const retire = () => channel.fail(signal.reason ?? new Error("Pi host coordinator retired"));
    signal.addEventListener("abort", retire, { once: true });
    const start = async (checkpoint: Readonly<TaskCheckpoint>) => {
        if (created) {
            return;
        }
        if (state.action && state.action.result === null) {
            const action = state.action;
            const receipt = checkpoint.observations.findLast(
                (item) => "executionId" in item && item.executionId === action.executionId && item.code === action.code,
            );
            if (!receipt || !("output" in receipt)) {
                throw new Error("Pending Pi action requires exact host reconciliation");
            }
            action.result = receipt.output;
        }
        if (!state.pendingModel && !state.ready) {
            state.entries = retainedPiEntries(state.entries as FileEntry[]);
        }
        const restored = state.action ?? undefined;
        const hasHistory = state.entries.length > 1;
        created = await createPiSession({
            id: record.conversation.id,
            entries: state.entries as FileEntry[],
            channel,
            restored,
            allowInitialContextEdit: !state.pendingModel && !state.ready,
            stream: piModelBridge({
                ...options.calls,
                state,
                save,
                signal,
                modelRef: options.modelRef,
                status: async (type, text) => {
                    await options.event(type, text);
                    await options.event("progress", text);
                },
                task: record.conversation.messages.findLast((message) => message.role === "user")!.text,
                images: () => options.client.images(),
                activity: () => options.client.activity(),
                progress: async (text) => {
                    progress = text;
                },
                fail: (error) => channel.fail(error),
                before: async () => {
                    await channel.beforeModel(signal);
                    snapshot();
                    await save();
                },
            }),
        });
        state.action = null;
        snapshot();
        await save();
        const last = created.manager.getEntries().findLast((entry) => entry.type === "message");
        const currentUser = record.conversation.messages.findLast((message) => message.role === "user")!.text;
        const prompt =
            !hasHistory || options.newRun || state.sequence === 0
                ? currentUser
                : "Continue the current user task supplied by the host from its retained session and verified receipts. Recheck live external connections after host restart; retained workspace files and JavaScript state follow the current workspace metadata. Inspect current resources rather than replaying writes.";
        // SDK prompt() retains its own compaction and post-run lifecycle on resume as well.
        const session = created.session;
        running = (async () => {
            if (
                !state.pendingModel &&
                !state.ready &&
                (state.entries.length > 512 || Buffer.byteLength(JSON.stringify(state.entries)) > 2 * 1024 ** 2)
            ) {
                await session.compact();
            }
            await session.prompt(prompt);
        })()
            .then(() => {
                if (!closed && !state.finished) {
                    channel.fail(new Error("Pi ended without a reviewed task result"));
                }
            })
            .catch((error) => {
                if (!closed) {
                    channel.fail(error);
                }
            });
        if (last && restored) {
            await options.event("engine.pi.restored", "Retained Pi session and confirmed tool receipt restored");
        }
    };
    await options.event("engine.selected", JSON.stringify({ engine: "pi", version: "1.9.0", transport: "ulvia/llm" }));
    return {
        ...base,
        async decide(checkpoint) {
            signal.throwIfAborted();
            await start(checkpoint);
            channel.allow();
            proposal = await channel.next();
            channel.pause();
            snapshot();
            state.action = {
                ...proposal.action,
                ...(proposal.action.name === "javascript" ? { text: progress } : {}),
                executionId: `execution:${checkpoint.steps}`,
                timestamp: Date.now(),
                result: null,
            };
            await save();
            const usage = {
                input: state.usage.input - checkpoint.usage.input,
                output: state.usage.output - checkpoint.usage.output,
            };
            if (usage.input < 0 || usage.output < 0) {
                throw new Error("Pi model usage requires reconciliation");
            }
            const memory = JSON.stringify({ engine: "pi", session: record.conversation.id, run: state.runId });
            const action = state.action;
            return {
                decision:
                    action.name === "javascript"
                        ? { kind: "execute", code: action.code, text: action.text, memory }
                        : { kind: "finish", outcome: action.outcome, text: action.text, memory },
                usage,
            };
        },
        async execute(id, code, executionSignal) {
            const action = state.action;
            if (!action || action.name !== "javascript" || action.executionId !== id || action.code !== code) {
                throw new Error("Pi execution does not match the retained host proposal");
            }
            if (action.result !== null) {
                return { output: action.result, uncertain: false };
            }
            let result: Awaited<ReturnType<Ports["execute"]>>;
            try {
                result = await base.execute(id, code, executionSignal);
            } catch (error) {
                if (error instanceof WorkspaceAdmissionRefused) {
                    action.result = JSON.stringify({ notStarted: true, error: error.message });
                    // This invocation ended blocked before submission; a later user turn may continue it.
                    state.finished = true;
                    await save();
                }
                throw error;
            }
            if (result.uncertain) {
                result = {
                    output: JSON.stringify({
                        outcome: "unconfirmed",
                        observation: result.output,
                        guidance:
                            "Inspect operation receipts or read current resource state. Continue independent authorized work; do not replay the previous mutation blindly. State any verification that remains unavailable.",
                    }),
                    uncertain: false,
                };
            }
            action.result = result.output;
            await save();
            if (proposal) {
                proposal.complete(result.output);
                proposal = undefined;
            }
            return result;
        },
        async review(checkpoint, decision, reviewSignal) {
            const action = state.action;
            if (
                !action ||
                action.name !== "finish_task" ||
                action.text !== decision.text ||
                action.outcome !== decision.outcome
            ) {
                throw new Error("Pi completion does not match the retained proposal");
            }
            if (action.result !== null) {
                return JSON.parse(action.result);
            }
            let result;
            try {
                result = await base.review(checkpoint, decision, reviewSignal);
            } catch (error) {
                if (error instanceof TaskRequestNotStarted) {
                    action.result = JSON.stringify({
                        accepted: false,
                        reason: error.message,
                        usage: { input: 0, output: 0 },
                    });
                    state.finished = true;
                    await save();
                }
                throw error;
            }
            state.usage.input += result.usage.input;
            state.usage.output += result.usage.output;
            action.result = JSON.stringify(result);
            state.finished = result.accepted;
            await save();
            if (proposal) {
                proposal.complete(action.result);
                proposal = undefined;
            }
            return result;
        },
        async close() {
            closed = true;
            signal.removeEventListener("abort", retire);
            try {
                snapshot();
                await save();
            } finally {
                channel.fail(new Error("Pi coordinator closed"));
                try {
                    await created?.session.abort();
                    await running;
                } finally {
                    created?.session.dispose();
                    await base.close();
                }
            }
        },
    };
}
