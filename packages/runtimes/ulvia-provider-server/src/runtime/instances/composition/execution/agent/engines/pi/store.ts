import { piReceiptRetention } from "../piRetention";
import type { AgentRecord } from "@bernouy/agents";
import type { Db } from "mongodb";
import type { FieldCrypto } from "@bernouy/envelope-crypto";
import type { ExecutionBudgets } from "../../../accounting/budgets";
import { piJournalRecords } from "../piCodec";
import { parsePiState, piStateWriter } from "./state";
import type { PiState } from "./state";
const maximumBytes = 4 * 1024 * 1024;
export async function piSessions(
    db: Db,
    crypto: FieldCrypto,
    instanceId: string,
    budgets: ExecutionBudgets,
    retention?: {
        retire(owner: string, id: string, conversationId: string): Promise<void>;
        failed(conversationId: string): void;
        capture?(record: Readonly<AgentRecord>, state: Readonly<PiState>): Promise<void>;
    },
) {
    const records = piJournalRecords(db, instanceId, crypto);
    await records.init();
    return async (record: Readonly<AgentRecord>) => {
        const id = record.conversation.id;
        const context = JSON.parse(record.contextJson!);
        const runId = record.conversation.runs.at(-1)!.id;
        let retained = await records.get(record.owner, id);
        if (!retained) {
            await budgets.hold(await budgets.source(), `pi-session:${id}`, { "agents.eventBytes": maximumBytes });
            const initial: PiState = {
                format: "ulvia-pi-session/v1",
                revision: 1,
                pin: context.pin,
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
            if (!(await records.insert(record.owner, id, 1, initial))) {
                throw new Error("Concurrent Pi session initialization");
            }
            retained = initial;
        }
        const state = parsePiState(retained);
        await retention?.capture?.(record, state);
        const newRun = state.runId !== runId;
        if (state.pin !== context.pin && !newRun) {
            throw new Error("Pi session Provider pin changed; explicit reconciliation required");
        }
        const release = retention
            ? piReceiptRetention((requestId) =>
                  retention.retire(
                      JSON.stringify([instanceId, context.context.siteId, JSON.parse(context.pin)[0]]),
                      requestId,
                      id,
                  ),
              )
            : null;
        const save = piStateWriter(records, record.owner, id, state, async (committed) => {
            await retention?.capture?.(record, committed);
            if (release) {
                try {
                    await release(committed);
                } catch {
                    retention!.failed(id);
                }
            }
        });
        if (newRun) {
            const previous = record.conversation.runs.find((run) => run.id === state.runId);
            if (
                !state.finished &&
                !state.pendingModel &&
                !state.ready &&
                previous &&
                ["uncertain", "failed", "cancelled", "blocked"].includes(previous.state) &&
                !previous.usageUncertain
            ) {
                if (state.action?.result === null) {
                    state.action.result =
                        "The previous invocation ended without a confirmed effect. No old operation was replayed and no inspection is implied. Read current resources and operation receipts before a new action; continue independent work.";
                }
                state.finished = true;
            }
            if (!state.finished || state.pendingModel || state.ready || state.action?.result === null) {
                throw new Error("Previous Pi run requires reconciliation; no action was repeated");
            }
            // A new authorized invocation may bind a closed journal to its reviewed current Provider.
            // Pending work above is never carried across an association change.
            state.pin = context.pin;
            state.runId = runId;
            state.usage = { input: 0, output: 0 };
            state.finished = false;
            await save();
        }
        return { state, save, newRun };
    };
}
