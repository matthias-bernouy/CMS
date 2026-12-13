import { archivePanel } from "./archive.asset.js";
import { feedbackPanel } from "./feedback.asset.js";
import { canSend, resolveAgentProtocol } from "./permissions.asset.js";
import { workspacePanel } from "./workspace.asset.js";
import { transcriptView } from "./transcript.asset.js";
import { runMetrics } from "./metrics.asset.js";
import { activityHistory } from "./history.asset.js";
const $ = (selector) => document.querySelector(selector);
const renderTranscript = transcriptView();
const renderMetrics = runMetrics();
const callBase = new URL("../call/", import.meta.url).pathname;
let contract;
let lastWorkspaceRefresh = 0;
let connectionError = false;
let selected,
    conversation,
    busy = false,
    polling = false,
    refreshGeneration = 0;
async function call(name, input = {}, query = false) {
    contract ??= await resolveAgentProtocol(callBase);
    const legacy = {
        "conversations.open": "conversations.create",
        "conversations.inspect": "conversations.get",
        "runs.start": "runs.create",
    };
    const operation = contract.durable ? name : (legacy[name] ?? name);
    const response = await fetch(contract.path + operation.replaceAll(".", "/"), {
        method: query ? "QUERY" : "POST",
        headers: { "content-type": "application/json", ...(!query ? { "idempotency-key": crypto.randomUUID() } : {}) },
        credentials: "same-origin",
        body: JSON.stringify(input),
    });
    const value = await response.json();
    if (!response.ok) {
        throw new Error(value.error?.message ?? value.error?.code ?? `CMS request refused (${response.status})`);
    }
    return value;
}
function error(reason) {
    connectionError = reason instanceof TypeError && /fetch|network/i.test(reason.message);
    $("#error").hidden = false;
    $("#error").textContent = reason.message;
}
const workspace = workspacePanel({
    call,
    supportsWorkspace: () => contract?.workspace === true,
    error,
    updated: render,
    current: () => ({ conversation: conversation?.id === selected ? conversation : undefined, busy }),
});
const archives = archivePanel({ call });
const drafts = new Map();
function switchDraft(id) {
    const prompt = $("#prompt");
    if (prompt.value) {
        drafts.set(selected, prompt.value);
    } else {
        drafts.delete(selected);
    }
    prompt.value = drafts.get(id) ?? "";
    drafts.delete(id);
}
const historyPanel = activityHistory({ call, error, current: () => conversation });
const diagnostics = feedbackPanel({ call, current: () => conversation, error });
function render() {
    diagnostics.update(conversation, contract?.diagnostics === true);
    workspace.disable();
    for (const button of $("#conversations").querySelectorAll("button")) {
        button.disabled = busy;
        button.setAttribute("aria-current", String(selected === button.dataset.id));
    }
    renderTranscript(conversation);
    renderMetrics(conversation);
    historyPanel.update(conversation);
    archives.update(contract?.archive ? conversation?.id : undefined);
    $("#conversation-title").textContent = conversation?.title ?? "New conversation";
    $("#conversation-meta").textContent = conversation
        ? "Private conversation · saved in this instance"
        : "Private conversation · using your current access";
    $("#instance-name").textContent = location.host;
    const run = conversation?.runs.at(-1),
        running = run?.state === "running";
    $("#new").disabled = busy;
    $("#prompt").readOnly = busy;
    $("#send").disabled = !canSend(selected, conversation, busy, workspace.locked());
    $("#cancel").hidden = !running && !(run?.usageUncertain && ["paused", "failed"].includes(run.state));
    const progress = run?.activity?.progress ?? run?.events.filter((event) => event.type === "progress").at(-1)?.text;
    const resumed = running && run.events.some((event) => event.type === "run.resumed");
    $("#status").textContent =
        run?.error ??
        (busy
            ? "Sending your request…"
            : running
              ? `${resumed ? "Task resumed from saved progress. Earlier interruptions are historical. " : ""}${progress ?? "Working…"}`
              : "");
}
async function refresh(updateList = true) {
    const generation = updateList ? ++refreshGeneration : refreshGeneration;
    const selectedId = selected;
    if (updateList) {
        const result = await call("conversations.list", { limit: 50 }, true);
        if (generation !== refreshGeneration) {
            return;
        }
        $("#login").hidden = true;
        $("#application").hidden = false;
        $("#logout").hidden = false;
        function renderList() {
            $("#conversations").replaceChildren(
                ...result.items.map((item) => {
                    const button = document.createElement("button");
                    const label = document.createElement("span");
                    label.className = "conversation-name";
                    label.textContent = item.title;
                    button.append(label);
                    button.title = item.title;
                    button.dataset.id = item.id;
                    button.setAttribute("aria-current", String(selected === item.id));
                    button.disabled = busy;
                    button.onclick = async () => {
                        if (busy) {
                            return;
                        }
                        switchDraft(item.id);
                        selected = item.id;
                        conversation = undefined;
                        render();
                        void workspace.refresh().catch(error);
                        history.replaceState(null, "", `?conversation=${encodeURIComponent(selected)}`);
                        await refresh().catch(error);
                    };
                    return button;
                }),
            );
            if (result.nextCursor) {
                const more = document.createElement("button");
                more.textContent = "Load more conversations";
                more.onclick = async () => {
                    if (busy || generation !== refreshGeneration) {
                        return;
                    }
                    more.disabled = true;
                    try {
                        const next = await call("conversations.list", { cursor: result.nextCursor, limit: 50 }, true);
                        if (generation !== refreshGeneration) {
                            return;
                        }
                        result.items.push(...next.items);
                        result.nextCursor = next.nextCursor;
                        renderList();
                    } catch (reason) {
                        error(reason);
                        more.disabled = false;
                    }
                };
                $("#conversations").append(more);
            }
        }
        renderList();
    }
    const current = selectedId ? await call("conversations.inspect", { conversationId: selectedId }, true) : undefined;
    if (generation !== refreshGeneration || selected !== selectedId) {
        return;
    }
    conversation = current;
    if (connectionError) {
        $("#error").hidden = true;
        connectionError = false;
    }
    render();
    if (updateList || conversation?.runs.at(-1)?.state !== "running" || Date.now() - lastWorkspaceRefresh >= 15000) {
        lastWorkspaceRefresh = Date.now();
        // Workspace metadata is independent of the conversation read and command receipt.
        await workspace.refresh().catch((reason) => {
            if (generation === refreshGeneration && selectedId === selected) {
                error(reason);
            }
        });
    }
}
$("#login").onsubmit = async (event) => {
    event.preventDefault();
    try {
        const response = await fetch(callBase + "ulvia/cms.access/login-password", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email: $("#email").value, password: $("#password").value }),
        });
        $("#password").value = "";
        if (!response.ok) {
            throw new Error("Sign-in failed");
        }
        await refresh();
    } catch (reason) {
        error(reason);
    }
};
$("#logout").onclick = async () => {
    await fetch(callBase + "ulvia/cms.access/logout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
    });
    location.reload();
};
$("#new").onclick = () => {
    $("#error").hidden = true;
    switchDraft(undefined);
    selected = undefined;
    refreshGeneration++;
    void refresh().catch(error);
    history.replaceState(null, "", location.pathname);
    conversation = undefined;
    render();
    void workspace.refresh().catch(error);
    $("#prompt").focus();
};
$("#composer").onsubmit = async (event) => {
    event.preventDefault();
    if (!canSend(selected, conversation, busy, workspace.locked())) {
        return;
    }
    busy = true;
    render();
    $("#error").hidden = true;
    try {
        const message = $("#prompt").value;
        if (!selected) {
            selected = crypto.randomUUID();
            history.replaceState(null, "", `?conversation=${encodeURIComponent(selected)}`);
            conversation = await call("conversations.open", {
                id: selected,
                title: Array.from(message.trim()).slice(0, 64).join(""),
            });
            selected = conversation.id;
            history.replaceState(null, "", `?conversation=${encodeURIComponent(selected)}`);
        }
        await call("runs.start", {
            conversationId: selected,
            expectedRevision: conversation.revision,
            message,
        });
        $("#prompt").value = "";
        await refresh();
    } catch (reason) {
        error(reason);
        // Observe an already accepted mutation before enabling another send; never automatically repeat it.
        await refresh().catch(() => {
            conversation = undefined;
        });
    } finally {
        busy = false;
        render();
    }
};
$("#cancel").onclick = async () => {
    if (!conversation || selected !== conversation.id) {
        return;
    }
    try {
        await call("runs.cancel", { conversationId: selected, runId: conversation.runs.at(-1).id });
        await refresh();
    } catch (reason) {
        error(reason);
    }
};
setInterval(async () => {
    const run = conversation?.runs.at(-1);
    if (polling || !run || (run.state !== "running" && !run.usageUncertain)) {
        return;
    }
    polling = true;
    try {
        await refresh(false);
    } catch (reason) {
        error(reason);
    } finally {
        polling = false;
    }
}, 2000);
const restored = new URLSearchParams(location.search).get("conversation");
if (restored && /^[0-9a-f-]{36}$/u.test(restored)) {
    selected = restored;
}
void refresh().catch(() => {});

for (const button of document.querySelectorAll("[data-prompt]")) {
    button.onclick = () => {
        $("#prompt").value = button.dataset.prompt;
        $("#prompt").focus();
    };
}
$("#toggle-history").onclick = () => {
    const expanded = $("#toggle-history").getAttribute("aria-expanded") !== "true";
    $("#toggle-history").setAttribute("aria-expanded", String(expanded));
    $("#history").classList.toggle("is-open", expanded);
};
