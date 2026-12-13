import { runTask } from "@bernouy/agent-runtime";
import type { JobStore } from "@bernouy/system-jobs";
import { piAgentPorts } from "../../../src/runtime/instances/composition/execution/agent/engines/pi/ports";
import { childId } from "../../../src/runtime/instances/composition/execution/agent/state/identity";
import { reconcileReview } from "../../../src/runtime/instances/composition/execution/agent/state/recovery/review";
import { harness } from "./harness";
import { expect, test } from "bun:test";
import { agentPorts } from "../../../src/runtime/instances/composition/execution/agent/engines/ports";
import { newTaskCheckpoint } from "@bernouy/agent-runtime";
type Options = Parameters<typeof agentPorts>[0];
test("shared reviewer judges task evidence without requiring the legacy decision-memory format", async () => {
    let prompt = "";
    const client = {
        bridge: async () => ({ items: [] }),
        images: () => [],
        activity: () => ({}),
        provider: async () => ({}),
        close: async () => {},
    } as unknown as Options["client"];
    const gateway = {
        siteId: "site",
        invoker: {
            resolveContract: async () => ({ release: { capabilities: [] } }),
            invoke: async (input: { capabilityId: string; input: { prompt?: string } }) => {
                if (input.input.prompt) {
                    prompt = input.input.prompt;
                }
                return {
                    kind: "success",
                    output:
                        input.capabilityId === "requests.create"
                            ? {}
                            : {
                                  state: "succeeded",
                                  outputJson: JSON.stringify({
                                      text: JSON.stringify({ accepted: true, reason: "Verified user result" }),
                                      usage: { input: 5, output: 2 },
                                  }),
                              },
                };
            },
        },
    } as unknown as Options["gateway"];
    const record = {
        contextJson: JSON.stringify({
            context: { invocation: { contractId: "ulvia/agents" }, contractVersion: "2.0.0" },
            grants: null,
        }),
        checkpoint: newTaskCheckpoint(true),
        conversation: {
            runs: [{ id: crypto.randomUUID() }],
            messages: [{ role: "user", text: "Read the test draft" }],
        },
    } as Options["record"];
    const ports = await agentPorts({
        client,
        gateway,
        record,
        profile: { agentModelRef: "test", models: [{ ref: "test", name: "Test" }] } as Options["profile"],
        signal: new AbortController().signal,
        bridges: new Map(),
        event: async () => {},
    });
    try {
        const checkpoint = newTaskCheckpoint(true);
        checkpoint.pending = { kind: "review", id: "review:1" };
        await ports.review(
            checkpoint,
            { kind: "finish", outcome: "completed", text: "Draft read back", memory: '{"engine":"pi"}' },
            new AbortController().signal,
        );
        expect(prompt).not.toContain("In every decision, update memory");
        expect(prompt).not.toContain("In this decision only, update memory");
        expect(prompt).toContain("never reject its format");
        expect(prompt).toContain("independently reading the result");
    } finally {
        await ports.close();
    }
});

test.each(["succeeded", "uncertain"])(
    "real Pi preserves the finish proposal when review receipt state is %s",
    async (state) => {
        const h = harness([
            { name: "javascript", code: "saveAndReadDraft()" },
            { name: "finish_task", text: "Saved draft" },
        ]);
        h.state.pin = JSON.stringify(["installation", "version", "digest"]);
        h.record.contextJson = JSON.stringify({
            pin: h.state.pin,
            context: { siteId: "site", invocation: { instanceId: "instance" } },
        });
        const limits = {
            maxSteps: null,
            maxTokens: null,
            maxContextChars: 96000,
            maxCodeChars: 16384,
            maxOutputChars: 60000,
            maxResponseChars: 12000,
        };
        const reviews: string[] = [];
        const execute = async () => {
            const ports = await piAgentPorts({
                ...h.options,
                base: {
                    ...h.options.base,
                    review: async (checkpoint, decision, signal) => {
                        reviews.push(checkpoint.pending!.id);
                        if (reviews.length === 1) {
                            throw new Error("Review transport interrupted");
                        }
                        return h.options.base.review(checkpoint, decision, signal);
                    },
                },
            });
            try {
                return await runTask(
                    h.record.checkpoint!,
                    limits,
                    {
                        ...ports,
                        authorize: async () => {},
                        save: async (value) => {
                            h.record.checkpoint = structuredClone(value);
                        },
                        progress: async () => {},
                    },
                    h.options.signal,
                );
            } finally {
                await ports.close();
            }
        };
        await expect(execute()).rejects.toThrow("Review transport interrupted");
        expect(h.record.checkpoint?.pending?.id).toBe("review:2");
        const id = childId(h.state.runId, "review:2");
        const jobs = {
            get: async () => ({
                id,
                owner: JSON.stringify(["instance", "site", "installation"]),
                kind: "llm.requests",
                state,
                updatedAt: new Date(Date.now() - 10000).toISOString(),
                error: { code: "INFERENCE_STOPPED_TIMEOUT" },
                outputJson:
                    state === "succeeded"
                        ? JSON.stringify({
                              usage: { input: 7, output: 2 },
                              text: JSON.stringify({ accepted: true, reason: "Verified" }),
                          })
                        : null,
            }),
        } as unknown as JobStore;
        const next = await reconcileReview(h.record, jobs, "instance", "site", h.options);
        expect(next?.pending).toBeNull();
        h.record.checkpoint = next;
        const result = state === "succeeded" ? next : await execute();
        expect(result?.result?.text).toBe("Saved draft");
        expect(h.state.finished).toBe(true);
        expect(h.executions).toEqual(["execution:1:saveAndReadDraft()"]);
        expect(h.requests).toHaveLength(2);
        expect(reviews).toEqual(state === "succeeded" ? ["review:2"] : ["review:2", "review:3"]);
    },
);
