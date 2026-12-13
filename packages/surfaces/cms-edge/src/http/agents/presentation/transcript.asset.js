import { messageContent } from "./message.asset.js";
function eventLabel(event) {
    const labels = {
        "sdk.request": "SDK request",
        "run.handoff": "Task checkpoint saved for restart",
        "run.resumed": "Task resumed from its checkpoint",
        "discovery.contracts": "Discovered installed capabilities",
        "execution.started": "Running JavaScript in the workspace",
        "execution.completed": "JavaScript result",
        "capability.result": "Tool result",
        "capability.refused": "Tool request refused",
        "capability.failed": "Tool outcome needs inspection",
        "workspace.artifact": "Workspace file retained",
        "workspace.recovery.started": "Restoring workspace files",
        "workspace.recovered": "Workspace restored; JavaScript memory reset",
        "execution.interrupted": "Checking interrupted execution",
        "cleanup.failed": "Resource cleanup needs attention",
        "binary.received": "File received",
        "image.attached": "Capture attached to the model",
        "context.compaction.prepared": "Condensed earlier observations",
        "context.compaction.started": "Summarizing conversation history",
        "context.compaction.completed": "Conversation summary saved",
        "inference.interrupted": "Inference interrupted — awaiting recovery",
        "inference.reconciled": "Inference recovered from its receipt",
        "activity.preview-limit": "Activity previews limited — live status",
        progress: "Progress update",
    };
    if (event.type === "capability.request") {
        try {
            const value = JSON.parse(event.text);
            return `${value.contractId} / ${value.capabilityId}`;
        } catch {
            return "Tool call";
        }
    }
    return labels[event.type] ?? event.type;
}
/** Keep inspected history and expanded tool details stable across metadata polls. */
export function transcriptView() {
    const messages = document.querySelector("#messages"),
        list = document.querySelector("#message-list"),
        activity = document.querySelector("#activity");
    let conversationId, runId, messagesKey, activityKey;
    return (conversation) => {
        const nextId = conversation?.id,
            rows = conversation?.messages ?? [],
            run = conversation?.runs.at(-1);
        const key = JSON.stringify([nextId, rows]);
        const previous = messages.scrollTop;
        const follow =
            nextId !== conversationId ||
            (key !== messagesKey && rows.at(-1)?.role === "user") ||
            messages.scrollHeight - messages.clientHeight - previous < 48;
        let changed = false;
        document.querySelector("#empty").hidden = !!rows.length;
        if (key !== messagesKey) {
            list.replaceChildren(
                ...rows.map((message) => {
                    const article = document.createElement("article"),
                        label = document.createElement("strong"),
                        text = document.createElement("div");
                    article.className = `message ${message.role}`;
                    label.textContent = message.role === "user" ? "You" : "✦ Ulvia";
                    text.append(messageContent(message.text));
                    article.append(label, text);
                    return article;
                }),
            );
            messagesKey = key;
            changed = true;
        }
        const events = (run?.events ?? []).filter(
            (event) => !["authority.grants", "model.selected", "run.started", "run.finished"].includes(event.type),
        );
        const nextActivity = JSON.stringify([run?.id, events]);
        document.querySelector("#activity-panel").hidden = !run;
        document.querySelector("#activity-state").textContent =
            run?.state === "running" ? "Working…" : (run?.state ?? "");
        if (nextActivity !== activityKey) {
            const opened =
                run?.id === runId
                    ? new Set(Array.from(activity.children).flatMap((element, index) => (element.open ? [index] : [])))
                    : new Set();
            activity.replaceChildren(
                ...events.map((event, index) => {
                    const details = document.createElement("details"),
                        label = document.createElement("summary"),
                        title = document.createElement("span"),
                        time = document.createElement("time"),
                        body = document.createElement("pre");
                    title.textContent = eventLabel(event);
                    time.textContent = new Date(event.at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                    });
                    time.dateTime = event.at;
                    label.append(title, time);
                    body.textContent = event.text;
                    details.open = opened.has(index) || event.type === "activity.preview-limit";
                    details.append(label, body);
                    return details;
                }),
            );
            activityKey = nextActivity;
            changed = true;
        }
        if (changed) {
            messages.scrollTop = follow ? messages.scrollHeight : previous;
        }
        conversationId = nextId;
        runId = run?.id;
    };
}
