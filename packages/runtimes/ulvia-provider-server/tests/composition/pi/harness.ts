import { newTaskCheckpoint } from "@bernouy/agent-runtime";
import type { AgentRecord } from "@bernouy/agents";
import type { piAgentPorts } from "../../../src/runtime/instances/composition/execution/agent/engines/pi/ports";
import type { PiState } from "../../../src/runtime/instances/composition/execution/agent/engines/pi/state";
export type Options = Parameters<typeof piAgentPorts>[0];
export function harness(actions: { name: string; code?: string; text?: string; outcome?: string }[]) {
    const runId = crypto.randomUUID();
    const state: PiState = {
        format: "ulvia-pi-session/v1",
        revision: 1,
        pin: "test-pin",
        runId,
        sequence: 0,
        usage: { input: 0, output: 0 },
        entries: [],
        action: null,
        pendingModel: null,
        ready: null,
        summaries: [],
        finished: false,
    };
    const record = {
        owner: "private-user",
        contextJson: "{}",
        checkpoint: newTaskCheckpoint(true),
        conversation: {
            id: crypto.randomUUID(),
            messages: [
                {
                    role: "user",
                    text: "Create a draft and independently read it back; continue if capture is unavailable.",
                },
            ],
            runs: [{ id: runId }],
        },
    } as AgentRecord;
    const requests: { requestId: string; prompt: string }[] = [];
    const executions: string[] = [];
    const saved: PiState[] = [];
    let uncertain = false;
    let inputTokens = 100;
    let actionIndex = 0;
    const base = {
        async decide() {
            throw new Error("Legacy decision loop must not run");
        },
        async review() {
            return { accepted: true, reason: "Saved draft read back", usage: { input: 3, output: 2 } };
        },
        async execute(id: string, code: string) {
            executions.push(`${id}:${code}`);
            return {
                output:
                    code === "capture()"
                        ? '{"error":"Browser BUSY; no CMS mutation attempted"}'
                        : '{"pageId":"page-1","revision":1,"published":false}',
                uncertain,
            };
        },
        async close() {},
    };
    const options: Options = {
        base,
        state,
        record,
        signal: new AbortController().signal,
        modelRef: "development",
        event: async () => {},
        client: { images: () => [], activity: () => ({}) } as unknown as Options["client"],
        save: async () => {
            state.revision++;
            saved.push(structuredClone(state));
        },
        calls: {
            async invoke(_contract, _capability, input) {
                requests.push(input as { requestId: string; prompt: string });
                return {};
            },
            async poll(_contract, _capability, input) {
                const index = requests.findIndex(
                    (request) => request.requestId === (input as { requestId: string }).requestId,
                );
                if (requests[index]?.prompt.includes("This is a context summarization request.")) {
                    return {
                        text: JSON.stringify({
                            text: "User requested a test draft. The previous tool receipt is confirmed. Continue with the remaining action and independent readback; never replay a confirmed mutation.",
                            tool: null,
                        }),
                        usage: { input: 100, output: 40 },
                    };
                }
                const action = actions[actionIndex++];
                if (!action) {
                    throw new Error(`Unexpected model request ${index}`);
                }
                return {
                    text: JSON.stringify({
                        text: "Public progress",
                        tool: { code: "", text: "", outcome: "completed", ...action },
                    }),
                    usage: { input: inputTokens, output: 20 },
                };
            },
        },
    };
    return {
        options,
        requests,
        executions,
        saved,
        state,
        record,
        tokens: (value: number) => {
            inputTokens = value;
        },
        uncertain: () => {
            uncertain = true;
        },
    };
}
