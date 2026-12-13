/** Read the selected catalogue before invoking; never retry a business command under another identity. */
export async function resolveAgentContract(callBase) {
    const catalogue = new URL("../client/capabilities", new URL(callBase, location.origin));
    for (const contractId of ["ulvia/agents", "ulvia/cms.agents"]) {
        const url = new URL(catalogue);
        url.search = new URLSearchParams({ contractId, capabilityId: "conversations.list", limit: "1" });
        const response = await fetch(url, { credentials: "same-origin" });
        if (!response.ok) {
            throw new Error("Agent catalogue is unavailable");
        }
        const value = await response.json();
        if (value.items?.some((item) => item.contractId === contractId)) {
            return callBase + contractId + "/agents/";
        }
    }
    throw new Error("No selected Agent contract is available");
}

/** Inspect the selected protocol before a command; never retry a command through another capability. */
export async function resolveAgentProtocol(callBase) {
    const path = await resolveAgentContract(callBase);
    const url = new URL("../client/capabilities", new URL(callBase, location.origin));
    url.search = new URLSearchParams({
        contractId: path.includes("cms.agents") ? "ulvia/cms.agents" : "ulvia/agents",
        limit: "50",
    });
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) {
        throw new Error("Agent catalogue is unavailable");
    }
    const value = await response.json();
    return {
        path,
        archive: ["conversations.archive", "events.archived"].every((id) =>
            value.items?.some((item) => item.id === id),
        ),
        durable: value.items?.some((item) => item.id === "runs.start") === true,
        diagnostics: value.items?.some((item) => item.id === "feedback.create") === true,
    };
}

export function canSend(selected, conversation, busy, locked) {
    const run = conversation?.runs.at(-1);
    return !busy && !locked && selected === conversation?.id && run?.state !== "running" && !run?.usageUncertain;
}
