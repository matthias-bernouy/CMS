/** Read-only snapshot browser, independent from the current revision used for commands. */
export function archivePanel({ call }) {
    const get = (id) => document.querySelector("#archive-" + id);
    const open = document.querySelector("#archives"),
        dialog = get("dialog"),
        status = get("status"),
        next = get("next"),
        messages = get("messages"),
        runs = get("runs"),
        events = get("events"),
        results = get("results");
    let conversationId,
        snapshot,
        cursor,
        after = 0,
        generation = 0;
    function resetActivity() {
        results.textContent = "";
        after = 0;
        events.disabled = !runs.value;
        events.textContent = "Load activity";
    }
    function clear() {
        snapshot = undefined;
        cursor = undefined;
        next.hidden = true;
        messages.replaceChildren();
        runs.replaceChildren();
        resetActivity();
    }
    async function load() {
        const request = ++generation;
        next.disabled = true;
        runs.disabled = true;
        events.disabled = true;
        status.textContent = "Loading snapshot…";
        try {
            const page = await call("conversations.archive", { conversationId, cursor }, true);
            if (request !== generation) {
                return;
            }
            clear();
            snapshot = page.window;
            if (!snapshot) {
                status.textContent = "No earlier snapshots saved.";
                return;
            }
            cursor = page.nextCursor;
            next.hidden = cursor === null;
            status.textContent =
                "Revision " +
                snapshot.revision +
                " · " +
                new Date(snapshot.updatedAt).toLocaleString() +
                " · Snapshots may overlap.";
            for (const message of snapshot.messages) {
                const row = document.createElement("p");
                row.textContent = (message.role === "user" ? "You" : "Ulvia") + "\n" + message.text;
                messages.append(row);
            }
            for (const run of snapshot.runs) {
                runs.append(new Option(run.state + " · " + run.id.slice(0, 8), run.id));
            }
            resetActivity();
            dialog.scrollTop = 0;
        } catch (reason) {
            if (request !== generation) {
                return;
            }
            status.textContent = reason.message;
        } finally {
            if (request === generation) {
                next.disabled = false;
                runs.disabled = !snapshot?.runs.length;
                events.disabled = !runs.value;
            }
        }
    }
    events.onclick = async () => {
        const request = ++generation;
        events.disabled = true;
        try {
            const page = await call(
                "events.archived",
                { conversationId, windowRevision: snapshot.revision, runId: runs.value, after, limit: 30 },
                true,
            );
            if (request !== generation) {
                return;
            }
            results.textContent =
                (page.truncated ? "Earlier activity is unavailable.\n" : "") +
                (page.items.map((row) => row.sequence + " · " + row.type + "\n" + row.text).join("\n\n") ||
                    "No retained activity.");
            after = page.nextCursor ?? 0;
            events.textContent = after ? "Next activity page" : "Reload activity";
        } catch (reason) {
            if (request === generation) {
                results.textContent = reason.message;
            }
        } finally {
            if (request === generation) {
                events.disabled = false;
            }
        }
    };
    next.onclick = load;
    runs.onchange = () => {
        generation++;
        resetActivity();
    };
    get("close").onclick = () => dialog.close();
    dialog.onclose = () => {
        if (!dialog.open) {
            generation++;
            clear();
        }
    };
    open.onclick = () => {
        clear();
        dialog.showModal();
        return load();
    };
    return {
        update(id) {
            if (conversationId !== id) {
                generation++;
                dialog.close();
                clear();
                conversationId = id;
            }
            open.hidden = !id;
        },
    };
}
