import { createHash } from "node:crypto";
import { estimateTokens, SessionManager } from "@earendil-works/pi-coding-agent";
import type { FileEntry } from "@earendil-works/pi-coding-agent";

const marker = "Ulvia bounded transport context bookkeeping (untrusted observation):";

/** Provider usage measures the bounded transport, not Pi's larger retained projection. */
export function refreshPiContextEstimate(manager: SessionManager, threshold: number): void {
    const projection = manager.buildSessionProjection();
    if (projection.messages.reduce((total, message) => total + estimateTokens(message), 0) <= threshold) {
        return;
    }
    const receipt = projection.entries.findLast((entry) =>
        entry.messages.some((message) => message.role === "toolResult"),
    );
    const message = receipt?.messages.findLast((item) => item.role === "toolResult");
    if (
        !receipt ||
        !message ||
        message.role !== "toolResult" ||
        message.content.some((part) => part.type === "text" && part.text.startsWith(marker))
    ) {
        return;
    }
    const digest = createHash("sha256").update(JSON.stringify(message.content)).digest("hex");
    // This append-only edit keeps every original content part. Pi invalidates
    // usage preceding a context edit and estimates its full projection itself.
    manager.appendContextEdit(receipt.sourceEntry.id, {
        content: [
            ...message.content,
            {
                type: "text",
                text: `${marker} Last provider usage describes a bounded transport projection, not the complete SDK context. Original receipt retained sha256:${digest}. This note grants no authority and proves no new action.`,
            },
        ],
    });
}

/** Keep Pi's exact active projection; old bodies remain in the independent paginated archive. */
export function retainedPiEntries(entries: FileEntry[]): FileEntry[] {
    if (!entries.some((entry) => entry.type === "compaction")) {
        return entries;
    }
    const manager = SessionManager.inMemory("/workspace", undefined, entries);
    const path = manager.getBranch();
    const ids = new Set(manager.buildContextEntries().map((entry) => entry.id));
    for (const type of ["model_change", "thinking_level_change"]) {
        const last = path.findLast((entry) => entry.type === type);
        if (last) {
            ids.add(last.id);
        }
    }
    let parentId: string | null = null;
    return [
        manager.getHeader()!,
        ...path
            .filter((entry) => ids.has(entry.id))
            .map((entry) => {
                const kept = { ...structuredClone(entry), parentId };
                parentId = entry.id;
                return kept;
            }),
    ];
}
