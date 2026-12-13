import type { AgentEvent } from "./Agents";
export type AgentHistoryEntry = AgentEvent & { sequence: number };
export type AgentHistoryPage = {
    items: AgentHistoryEntry[];
    nextCursor: number | null;
    earliestSequence: number | null;
    truncated: boolean;
};
/** Owner/instance scoping is supplied by the host; sequence cursors grant no authority. */
export interface AgentHistory {
    append(owner: string, conversationId: string, runId: string, event: AgentEvent): Promise<void>;
    list(owner: string, conversationId: string, runId: string, after: number, limit: number): Promise<AgentHistoryPage>;
}
