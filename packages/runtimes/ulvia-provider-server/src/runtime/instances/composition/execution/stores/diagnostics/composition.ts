import { agentProtocol } from "@bernouy/agents";
import { createHash } from "node:crypto";
import { currentTraceContext } from "@bernouy/logging/tracing";
import { AgentError } from "@bernouy/agents";
import { AgentDiagnostics } from "@bernouy/agents/diagnostics";
import type { AgentRecord, AgentAuthority, AgentStore } from "@bernouy/agents";
import type { ProviderStores } from "../../../../../stores/providerStores";
import type { ExecutionBudgets } from "../../accounting/budgets";
import { MongoAgentDiagnostics } from "./store";
import { CheckpointFragments } from "./checkpoints";
export type CaptureEvidence = (kind: string, value: unknown) => Promise<void>;
export async function composeDiagnostics(
    stores: ProviderStores,
    instanceId: string,
    budgets: ExecutionBudgets,
    enabled = false,
    maximumBytes: number | null = null,
) {
    const held = new Set<string>();
    const archive = new MongoAgentDiagnostics(
        stores.db,
        stores.fieldCrypto,
        instanceId,
        async (owner, id) => {
            if (!enabled) {
                throw new AgentError("CORE_UNAVAILABLE", "Diagnostic capture is not enabled by the host");
            }
            if (maximumBytes === null) {
                await budgets.requireUnbounded("agents.eventBytes");
                return;
            }
            const key = createHash("sha256")
                .update(JSON.stringify([owner, id]))
                .digest("hex");
            if (!held.has(key)) {
                await budgets.hold(await budgets.source(), `agent-diagnostics:${key}`, {
                    "agents.eventBytes": maximumBytes,
                });
                if (held.size >= 128) {
                    held.clear();
                }
                held.add(key);
            }
        },
        maximumBytes,
    );
    await archive.init();
    const fragments = new CheckpointFragments(stores.db, instanceId, archive);
    await fragments.init();
    const bind = (record: Readonly<AgentRecord>): CaptureEvidence | undefined => {
        if (
            !enabled ||
            !record.contextJson ||
            !agentProtocol(JSON.parse(record.contextJson).context.contractVersion).diagnostics
        ) {
            return undefined;
        }
        return async (kind, value) => {
            const retained = record.contextJson ? JSON.parse(record.contextJson) : null;
            const ambient = currentTraceContext(),
                origin = retained?.context?.trace;
            const trace = origin && ambient?.traceId !== origin.traceId ? origin : (ambient ?? origin);
            const item = await archive
                .capture(
                    record.owner,
                    record.conversation.id,
                    record.conversation.runs.at(-1)?.id ?? null,
                    kind,
                    value,
                    trace,
                )
                .catch(() => undefined);
            stores.logger.info("agents.evidence.capture", {
                outcome: item ? "captured" : "gap",
                conversationId: record.conversation.id,
                runId: record.conversation.runs.at(-1)?.id,
                kind,
                ...(item ? { evidenceId: item.id } : {}),
                ...(trace
                    ? { traceId: trace.traceId, invocationId: trace.spanId, parentInvocationId: trace.parentSpanId }
                    : {}),
            });
        };
    };
    const checkpoint = async (record: Readonly<AgentRecord>) => {
        const capture = bind(record);
        if (!capture) {
            return;
        }
        const retained = record.contextJson ? JSON.parse(record.contextJson) : null;
        const ambient = currentTraceContext(),
            origin = retained?.context?.trace;
        const trace = origin && ambient?.traceId !== origin.traceId ? origin : (ambient ?? origin);
        let snapshot;
        try {
            snapshot = await fragments.snapshot(record, trace);
        } catch {
            stores.logger.info("agents.evidence.checkpoint.unavailable", { conversationId: record.conversation.id });
            return;
        }
        await capture("agent.checkpoint", {
            ...snapshot,
            implementationPin: retained?.pin ?? null,
            grants: retained?.grants ?? null,
            lease: record.lease ? { ...record.lease, id: "[lease identifier omitted]" } : null,
        });
    };
    const service = (authority: AgentAuthority, store: AgentStore) =>
        new AgentDiagnostics(archive, {
            owned: async (context, id) => {
                const owner = await authority.administrator(context);
                const record = await store.get(owner, id);
                await authority.administrator(context);
                if (!record) {
                    throw new AgentError("NOT_FOUND");
                }
                return { owner, conversation: record.conversation };
            },
        });
    return { archive, bind, checkpoint, service };
}
