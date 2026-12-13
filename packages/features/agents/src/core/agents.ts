import { agentProtocol } from "./coordinator/protocol";
import { rollConversation } from "./history/window";
import { recoverInterruptedAgents } from "./coordinator/recovery";
import { recoverPausedAgents } from "./coordinator/paused";
import { AgentError } from "./errors";
import { executeAgent } from "./coordinator/run";
import { acknowledgeRun } from "./acknowledgements";
export { AgentError } from "./errors";
import { agentWorkspace } from "./workspace";
import { validateTaskGrants } from "./grants";
import { parseAgentRecord, parseAgentHead, maximumContextLength } from "./records";
import { newTaskCheckpoint } from "@bernouy/agent-runtime";
import type { ProviderCapabilityInvocationContext } from "@bernouy/cms-gateway/provider/server";
import type {
    AgentOptions,
    AgentServices,
    AgentRecord,
    AgentRun,
    AgentTaskGrant,
    AgentWorkspaceInput,
} from "../interfaces/Agents";
type AgentApi = AgentServices["agents"];
export class Agents implements AgentApi {
    private readonly running = new Set<Promise<void>>();
    private readonly active = new Map<string, AbortController>();
    private readonly updates = new Map<string, Promise<void>>();
    private readonly durableRuns = new Set<string>();
    private stopping = false;
    private recoveryCursor: string | null = null;
    constructor(private readonly options: AgentOptions) {
        if (
            options.leaseMilliseconds !== undefined &&
            (!Number.isSafeInteger(options.leaseMilliseconds) ||
                options.leaseMilliseconds < 1000 ||
                options.leaseMilliseconds > 300000)
        ) {
            throw new AgentError("INVALID_INPUT", "Invalid coordinator lease duration");
        }
    }
    async authorize(context: ProviderCapabilityInvocationContext): Promise<void> {
        await this.options.authority.administrator(context);
    }
    async create(context: ProviderCapabilityInvocationContext, input: { id: string; title: string }) {
        const owner = await this.options.authority.administrator(context);
        const now = new Date().toISOString();
        const record: AgentRecord = {
            owner,
            conversation: {
                id: input.id,
                revision: 1,
                title: input.title,
                createdAt: now,
                updatedAt: now,
                messages: [],
                runs: [],
            },
            checkpoint: null,
            contextJson: null,
            lease: null,
        };
        if (!(await this.options.store.insert(record))) {
            const previous = await this.owned(context, input.id);
            if (previous.conversation.title !== input.title) {
                throw new AgentError("REVISION_CONFLICT");
            }
            return previous.conversation;
        }
        return record.conversation;
    }
    private async owned(context: ProviderCapabilityInvocationContext, id: string) {
        const owner = await this.options.authority.administrator(context);
        const record = await this.options.store.get(owner, id);
        await this.options.authority.administrator(context);
        if (!record) {
            throw new AgentError("NOT_FOUND");
        }
        return parseAgentRecord(record);
    }
    async get(context: ProviderCapabilityInvocationContext, id: string) {
        return (await this.owned(context, id)).conversation;
    }
    async archive(context: ProviderCapabilityInvocationContext, input: { conversationId: string; cursor?: number }) {
        const { owner } = await this.owned(context, input.conversationId);
        if (!this.options.readArchive) {
            throw new AgentError("CORE_UNAVAILABLE");
        }
        const result = await this.options.readArchive(owner, input.conversationId, input.cursor);
        if (result.window && result.window.id !== input.conversationId) {
            throw new AgentError("NOT_FOUND");
        }
        await this.options.authority.administrator(context);
        return result;
    }
    async events(
        context: ProviderCapabilityInvocationContext,
        input: { conversationId: string; runId: string; windowRevision?: number; after?: number; limit?: number },
    ) {
        const record = await this.owned(context, input.conversationId);
        const window =
            input.windowRevision === undefined
                ? record.conversation
                : await this.options.getArchive?.(record.owner, input.conversationId, input.windowRevision);
        if (
            !window ||
            window.id !== input.conversationId ||
            (input.windowRevision !== undefined && window.revision !== input.windowRevision) ||
            !window.runs.some((run) => run.id === input.runId)
        ) {
            throw new AgentError("NOT_FOUND");
        }
        if (!this.options.history) {
            throw new AgentError("CORE_UNAVAILABLE");
        }
        const result = await this.options.history.list(
            record.owner,
            input.conversationId,
            input.runId,
            input.after ?? 0,
            input.limit ?? 30,
        );
        await this.options.authority.administrator(context);
        return result;
    }
    async acknowledge(
        context: ProviderCapabilityInvocationContext,
        input: {
            conversationId: string;
            runId: string;
            expectedRevision: number;
            acknowledgeUncertainEffects: boolean;
        },
    ) {
        const result = await acknowledgeRun(
            this.options,
            await this.owned(context, input.conversationId),
            context,
            input,
        );
        await this.options.authority.administrator(context);
        return result;
    }
    async workspace(
        context: ProviderCapabilityInvocationContext,
        action: "get" | "suspend" | "delete" | "recover",
        input: AgentWorkspaceInput,
    ) {
        const record = await this.owned(context, input.conversationId);
        const result = await agentWorkspace(this.options, record, context, action, input);
        await this.options.authority.administrator(context);
        return result;
    }
    async list(context: ProviderCapabilityInvocationContext, input: { cursor?: string; limit?: number }) {
        const owner = await this.options.authority.administrator(context);
        const result = await this.options.store.list(owner, input.cursor ?? null, input.limit ?? 20);
        await this.options.authority.administrator(context);
        return result;
    }
    async send(
        context: ProviderCapabilityInvocationContext,
        input: { conversationId: string; expectedRevision: number; message: string; grants?: AgentTaskGrant[] },
    ): Promise<AgentRun> {
        if (this.stopping) {
            throw new AgentError("BUSY");
        }
        const record = await this.owned(context, input.conversationId);
        const conversation = record.conversation;
        if (conversation.revision !== input.expectedRevision) {
            throw new AgentError("REVISION_CONFLICT");
        }
        if (
            record.lease ||
            conversation.runs.some((run) => run.state === "running") ||
            conversation.runs.at(-1)?.usageUncertain
        ) {
            throw new AgentError("BUSY");
        }
        const now = (this.options.now ?? Date.now)();
        const run: AgentRun = {
            id: crypto.randomUUID(),
            state: "running",
            steps: 0,
            usage: { input: 0, output: 0 },
            usageUncertain: false,
            events: [],
            error: null,
        };
        let grants: AgentTaskGrant[] | undefined;
        try {
            grants = input.grants === undefined ? undefined : validateTaskGrants(input.grants);
        } catch {
            throw new AgentError("INVALID_INPUT", "Invalid task authorization constraints");
        }
        const retainedContext = await this.options.authority.retain(context, grants);
        if (retainedContext.length > maximumContextLength) {
            throw new AgentError("INVALID_INPUT", "The combined task authorization exceeds its storage bound");
        }
        const durable =
            context.invocation?.contractId === "ulvia/agents" &&
            agentProtocol(context.contractVersion).durable &&
            context.invocation.capabilityId === "runs.start";
        await rollConversation(this.options, record, durable);
        record.contextJson = retainedContext;
        record.checkpoint = newTaskCheckpoint(durable);
        record.lease = {
            id: crypto.randomUUID(),
            expiresAt: now + (durable ? (this.options.leaseMilliseconds ?? 60000) : this.options.maximumSeconds * 1000),
            cancelRequested: false,
            ...this.options.executor,
        };
        const revision = conversation.revision++;
        conversation.messages.push({ role: "user", text: input.message });
        conversation.runs.push(run);
        conversation.updatedAt = new Date(now).toISOString();
        if (!(await this.options.store.replace(record, revision, "admission"))) {
            throw new AgentError("REVISION_CONFLICT");
        }
        this.launch(record, run);
        return structuredClone(run);
    }
    private launch(record: AgentRecord, run: AgentRun) {
        const release = this.options.retain();
        const task = this.execute(record, run)
            .catch(() => {})
            .finally(() => {
                release();
                this.running.delete(task);
            });
        this.running.add(task);
    }
    private async change(record: AgentRecord, mutate: () => void) {
        const id = JSON.stringify([record.owner, record.conversation.id]);
        const previous = this.updates.get(id) ?? Promise.resolve();
        const expectedLease = record.lease?.id;
        const next = previous.then(async () => {
            let mutated = false;
            for (let attempt = 0; attempt < 4; attempt++) {
                const storedHead = await this.options.store.head(record.owner, record.conversation.id);
                const fresh = storedHead ? parseAgentHead(storedHead) : null;
                if (!fresh || fresh.lease?.id !== expectedLease) {
                    throw new AgentError("REVISION_CONFLICT");
                }
                if (record.lease && fresh.lease) {
                    record.lease.cancelRequested ||= fresh.lease.cancelRequested;
                }
                if (!mutated) {
                    mutate();
                    mutated = true;
                }
                // A concurrent cancellation may win the CAS after the final mutation cleared the lease.
                const last = record.conversation.runs.at(-1);
                if (
                    fresh.lease?.cancelRequested &&
                    !record.lease &&
                    last?.usageUncertain &&
                    (last.state === "paused" || last.state === "failed")
                ) {
                    last.state = "cancelled";
                    last.error = "Cancelled while waiting for inference settlement.";
                }
                record.conversation.revision = fresh.revision + 1;
                record.conversation.updatedAt = new Date().toISOString();
                if (await this.options.store.replace(record, fresh.revision)) {
                    return;
                }
            }
            throw new AgentError("REVISION_CONFLICT");
        });
        this.updates.set(id, next);
        await next;
    }
    private execute(record: AgentRecord, run: AgentRun) {
        return executeAgent(this.options, record, run, {
            change: (mutate) => this.change(record, mutate),
            stopping: () => this.stopping,
            open: (controller, durable) => {
                this.active.set(run.id, controller);
                if (durable) {
                    this.durableRuns.add(run.id);
                }
            },
            close: () => {
                this.active.delete(run.id);
                this.durableRuns.delete(run.id);
                this.updates.delete(JSON.stringify([record.owner, record.conversation.id]));
            },
        });
    }
    async cancel(
        context: ProviderCapabilityInvocationContext,
        input: { conversationId: string; runId: string },
    ): Promise<{ requested: true }> {
        for (let attempt = 0; attempt < 4; attempt++) {
            const record = await this.owned(context, input.conversationId);
            const run = record.conversation.runs.find((run) => run.id === input.runId);
            if (!run) {
                throw new AgentError("NOT_FOUND");
            }
            if (
                run === record.conversation.runs.at(-1) &&
                run.usageUncertain &&
                (run.state === "paused" || run.state === "failed") &&
                !record.lease
            ) {
                const expected = record.conversation.revision++;
                run.state = "cancelled";
                run.error = "Cancelled while waiting for inference settlement.";
                record.conversation.updatedAt = new Date().toISOString();
                if (await this.options.store.replace(record, expected, "cancel")) {
                    return { requested: true };
                }
                continue;
            }
            if (run.state !== "running" || !record.lease) {
                return { requested: true };
            }
            const revision = record.conversation.revision++;
            record.lease.cancelRequested = true;
            if (await this.options.store.replace(record, revision, "cancel")) {
                this.active.get(run.id)?.abort();
                return { requested: true };
            }
        }
        throw new AgentError("REVISION_CONFLICT");
    }
    async recover() {
        await recoverInterruptedAgents(this.options, this.active, this.stopping, (record, run) =>
            this.launch(record, run),
        );
        if (!this.stopping && this.options.reconcile) {
            this.recoveryCursor = await recoverPausedAgents(this.options, this.recoveryCursor, (record, run) =>
                this.launch(record, run),
            );
        }
    }
    async stop() {
        this.stopping = true;
        for (const [runId, controller] of this.active) {
            if (!this.durableRuns.has(runId)) {
                controller.abort();
            }
        }
        await Promise.all([...this.running]);
    }
}
