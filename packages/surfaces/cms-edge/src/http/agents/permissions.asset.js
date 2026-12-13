/** Discover the exact selected Source once. Commands never fall back to another identity. */
export async function resolveAgentProtocol(callBase) {
    const contractId = "ulvia/agents";
    const url = new URL("../client/capabilities", new URL(callBase, location.origin));
    url.search = new URLSearchParams({ contractId, limit: "50" });
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) {
        throw new Error("Agent catalogue is unavailable");
    }
    const value = await response.json();
    const ids = new Set(value.items.filter((item) => item.contractId === contractId).map((item) => item.id));
    if (!ids.has("conversations.list")) {
        throw new Error("No selected Agent Source is available");
    }
    return {
        path: callBase + contractId + "/agents/",
        archive: ids.has("conversations.archive") && ids.has("events.archived"),
        workspace: ids.has("workspaces.get"),
        durable: ids.has("runs.start"),
        diagnostics: ids.has("feedback.create"),
    };
}

export function canSend(selected, conversation, busy, locked) {
    const run = conversation?.runs.at(-1);
    return !busy && !locked && selected === conversation?.id && run?.state !== "running" && !run?.usageUncertain;
}
