import { administrator, mintToken, revokeToken, sdk } from "./gateway";
import { isDraftScope } from "./policy";
import { draftBridge } from "./bridge/draft";
import { instanceBridge } from "./bridge/instance";
import { decide, review } from "./model";
import { runTask, newTaskCheckpoint } from "@bernouy/agent-runtime";
import { taskPrompt } from "./context";
import { startSandbox } from "../isolation/sandbox";
import type { Store } from "./store";
import type { LabConfig, Conversation, Run } from "./types";

export class Agent {
    readonly active = new Map<string, AbortController>();
    constructor(
        private readonly config: LabConfig,
        private readonly store: Store,
    ) {}
    async run(conversation: Conversation, run: Run, cookie: string) {
        const controller = new AbortController();
        this.active.set(run.id, controller);
        const timer = setTimeout(() => controller.abort(), 5 * 60_000);
        let tokenId: string | undefined;
        let sandbox: Awaited<ReturnType<typeof startSandbox>> | undefined;
        const event = async (type: string, value: unknown) => {
            await this.store.update(() => {
                if (run.events.length >= 100) {
                    throw new Error("Action event limit exceeded");
                }
                run.events.push({
                    at: new Date().toISOString(),
                    type,
                    text: (typeof value === "string" ? value : JSON.stringify(value)).slice(0, 16384),
                });
            });
        };
        try {
            await administrator(this.config, cookie);
            const token = await mintToken(this.config, cookie);
            tokenId = token.metadata.id;
            const client = sdk(this.config, token.token);
            sandbox = await startSandbox(this.config, conversation.id);
            let calls = 0;
            const authorize = async () => {
                controller.signal.throwIfAborted();
                if ((await administrator(this.config, cookie)) !== conversation.owner) {
                    throw new Error("Current administrator identity changed");
                }
            };
            const dispatch = isDraftScope(conversation.scope)
                ? draftBridge(
                      client,
                      conversation.scope,
                      run,
                      (mutate) => this.store.update(mutate),
                      event,
                      controller.signal,
                      () => controller.abort(),
                  )
                : instanceBridge(
                      client,
                      {
                          authorize,
                          event,
                          pending: (value) =>
                              this.store.update(() => {
                                  run.pendingMutation = value;
                              }),
                          abort: () => controller.abort(),
                      },
                      controller.signal,
                  );
            const bridge = async (method: string, args: unknown[]) => {
                if (!Array.isArray(args) || args.length > 4 || ++calls > 40) {
                    throw new Error("Capability call budget exceeded");
                }
                await authorize();
                if (!["call", "searchDocumentation", "readDocumentation"].includes(method)) {
                    await event("sdk.discovery", { method, args });
                }
                return dispatch(method, args);
            };
            const checkpoint = run.checkpoint ?? newTaskCheckpoint();
            if (!run.checkpoint && !isDraftScope(conversation.scope)) {
                const catalogue = await bridge("contracts", [{ limit: 20 }]);
                checkpoint.observations.push({
                    executionId: "bootstrap:catalogue",
                    code: "await ulvia.contracts({limit:20}) // trusted host bootstrap",
                    output: JSON.stringify({ logs: [JSON.stringify(catalogue)] }),
                });
            }
            const result = await runTask(
                checkpoint,
                {
                    maxSteps: 8,
                    maxTokens: 160000,
                    maxContextChars: 128000,
                    maxCodeChars: 16384,
                    maxOutputChars: 60000,
                    maxResponseChars: 12000,
                },
                {
                    authorize,
                    decide: async (state, signal) => {
                        await event("model", `Thinking with ${this.config.model}, step ${state.steps}/8`);
                        return decide(this.config, taskPrompt(this.config, conversation, state.observations), signal);
                    },
                    review: async (state, decision, signal) => {
                        const result = await review(this.config, conversation, state, decision, signal);
                        await event("task.review", {
                            outcome: decision.outcome,
                            accepted: result.accepted,
                            reason: result.reason,
                        });
                        return result;
                    },
                    execute: async (_id, code, signal) => {
                        await event("javascript", code);
                        const output = await sandbox!.execute(code, bridge, signal);
                        await event("tool.result", output);
                        return { output: JSON.stringify(output), uncertain: run.pendingMutation };
                    },
                    save: async (checkpoint, expectedRevision) => {
                        await this.store.update(() => {
                            if ((run.checkpoint?.revision ?? 0) !== expectedRevision) {
                                throw new Error("Task checkpoint revision changed");
                            }
                            run.checkpoint = structuredClone(checkpoint);
                            run.steps = checkpoint.steps;
                            run.usage = { ...checkpoint.usage };
                        });
                    },
                    progress: (text) => event("progress", text),
                },
                controller.signal,
            );
            await this.store.update(() => {
                run.state =
                    result.status === "completed"
                        ? "succeeded"
                        : result.status === "running"
                          ? "paused"
                          : result.status;
                if (result.status === "paused") {
                    run.error = "Task paused at its resource budget. No further action was executed.";
                }
                if (result.result) {
                    conversation.messages.push({ role: "assistant", text: result.result.text });
                }
            });
        } catch (error) {
            await this.store.update(() => {
                run.state =
                    run.pendingMutation || run.checkpoint?.status === "uncertain"
                        ? "uncertain"
                        : controller.signal.aborted
                          ? "cancelled"
                          : "failed";
                run.error = String(error instanceof Error ? error.message : error).slice(0, 2048);
            });
        } finally {
            clearTimeout(timer);
            await sandbox?.close();
            if (tokenId) {
                await revokeToken(this.config, cookie, tokenId).catch(() => {});
            }
            this.active.delete(run.id);
        }
    }
}
