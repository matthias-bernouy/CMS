const $ = (selector) => document.querySelector(selector);
import { api, error, mountAuthentication } from "./client.js";
import { renderScope } from "./scope.js";
let data;
let current;
let pending = false;
let lastPageRun;
function render() {
    $("#model").textContent = data.model;
    $("#conversations").replaceChildren(
        ...data.conversations.map((conversation) => {
            const button = document.createElement("button");
            button.textContent = conversation.title;
            button.setAttribute("aria-current", String(conversation.id === current));
            button.onclick = () => {
                current = conversation.id;
                render();
            };
            return button;
        }),
    );
    const conversation = data.conversations.find((value) => value.id === current);
    const run = conversation?.runs.at(-1);
    const running = run?.state === "running";
    renderScope(data.pages, conversation);
    if (conversation) {
        $("#messages").replaceChildren(
            ...conversation.messages.map((message) => {
                const element = document.createElement("article");
                element.className = `message ${message.role}`;
                const label = document.createElement("strong");
                label.textContent = message.role === "user" ? "You" : "Ulvia agent";
                element.append(label, document.createTextNode(message.text));
                return element;
            }),
        );
        $("#messages").scrollTop = $("#messages").scrollHeight;
    }
    $("#send").disabled = pending || running;
    $("#cancel").hidden = !running;
    const progress = running ? run.events.filter((event) => event.type === "progress").at(-1)?.text : "";
    $("#status").textContent = run
        ? `${progress ? progress + " · " : ""}${run.state} · ${run.steps}/8 steps · ${run.usage.input + run.usage.output} ${run.checkpoint?.usageUncertain ? "known model tokens · additional usage unknown" : "model tokens"}${run.error ? ` · ${run.error}` : ""}`
        : "";
    $("#activity").replaceChildren(
        ...(run?.events ?? []).map((event) => {
            const details = document.createElement("details");
            const summary = document.createElement("summary");
            summary.textContent = `${new Date(event.at).toLocaleTimeString()} · ${event.type}`;
            const pre = document.createElement("pre");
            pre.textContent = event.text;
            details.append(summary, pre);
            return details;
        }),
    );
    if (run && !running && lastPageRun !== run.id) {
        lastPageRun = run.id;
        void inspect();
    }
}
async function refresh() {
    data = await api("state");
    $("#login").hidden = true;
    $("#application").hidden = false;
    if (!current && data.conversations.length) {
        current = data.conversations.at(-1).id;
    }
    render();
}
async function inspect() {
    if (!current) {
        return;
    }
    try {
        const page = await api("inspect", { conversationId: current });
        $("#page-result").textContent = JSON.stringify(page, null, 2);
    } catch (reason) {
        error(reason.message);
    }
}
$("#composer").onsubmit = async (event) => {
    event.preventDefault();
    if (pending) {
        return;
    }
    pending = true;
    $("#send").disabled = true;
    try {
        if (!current) {
            const created = await api("conversations", {
                scope:
                    $("#mode").value === "instance"
                        ? { mode: "instance" }
                        : {
                              pageId: $("#page").value,
                              fields: [...document.querySelectorAll("fieldset input:checked")].map(
                                  (input) => input.value,
                              ),
                          },
            });
            current = created.id;
        }
        await api("send", { conversationId: current, message: $("#prompt").value });
        $("#prompt").value = "";
        await refresh();
    } catch (reason) {
        error(reason.message);
    } finally {
        pending = false;
        if (data) {
            render();
        }
    }
};
$("#new").onclick = () => {
    current = undefined;
    $("#mode").value = "instance";
    $("#messages").replaceChildren();
    $("#page-result").textContent = "Create a conversation for this instance or choose a restricted draft test.";
    render();
};
$("#cancel").onclick = async () => {
    const run = data.conversations.find((value) => value.id === current)?.runs.at(-1);
    try {
        await api("cancel", { conversationId: current, runId: run.id });
    } catch (reason) {
        error(reason.message);
    }
};
$("#inspect").onclick = inspect;
$("#mode").onchange = render;
$("#example").onclick = () => {
    $("#prompt").value =
        $("#mode").value === "instance"
            ? "Découvre les capacités et la documentation utiles pour créer des pages sur cette instance. Ne modifie rien et résume ce qui est disponible."
            : 'Lis le brouillon, puis change uniquement sa description en "Préparé avec mon agent Ulvia". Relis le résultat et confirme que la page reste non publiée.';
    $("#prompt").focus();
};
mountAuthentication(refresh);
void refresh().catch((reason) => {
    if (!reason.message.includes("sign-in")) {
        error(reason.message);
    }
});
setInterval(() => {
    if (
        data &&
        !$("#application").hidden &&
        data.conversations.find((value) => value.id === current)?.runs.at(-1)?.state === "running"
    ) {
        void refresh().catch(() => {});
    }
}, 1800);
