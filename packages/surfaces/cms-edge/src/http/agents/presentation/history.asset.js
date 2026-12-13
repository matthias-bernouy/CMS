/** Load one bounded retained page on demand. Conversation changes invalidate outstanding reads. */
export function activityHistory({ call, error, current }) {
    const panel = document.querySelector("#activity-history"),
        next = document.querySelector("#activity-history-next"),
        start = document.querySelector("#activity-history-start"),
        status = document.querySelector("#activity-history-status"),
        items = document.querySelector("#activity-history-items");
    let key,
        after = 0,
        generation = 0,
        busy = false;
    async function load(reset = false) {
        if (busy) {
            return;
        }
        const conversation = current(),
            run = conversation?.runs.at(-1),
            selected = key,
            version = ++generation;
        if (!run) {
            return;
        }
        if (reset) {
            after = 0;
        }
        busy = true;
        next.disabled = true;
        start.disabled = true;
        try {
            const page = await call(
                "events.list",
                { conversationId: conversation.id, runId: run.id, after, limit: 30 },
                true,
            );
            if (key !== selected || generation !== version) {
                return;
            }
            if (page.items.length) {
                items.replaceChildren(
                    ...page.items.map((event) => {
                        const row = document.createElement("details"),
                            summary = document.createElement("summary"),
                            body = document.createElement("pre");
                        summary.textContent = `${event.sequence} · ${event.type} · ${new Date(event.at).toLocaleTimeString()}`;
                        body.textContent = event.text;
                        row.append(summary, body);
                        return row;
                    }),
                );
                after = page.items.at(-1).sequence;
            } else if (reset) {
                items.replaceChildren();
            }
            status.textContent = page.truncated
                ? "Earlier activity has expired. Showing the available retained history."
                : page.items.length
                  ? `${page.items.length} retained events loaded.`
                  : "No new retained activity.";
            next.textContent = page.nextCursor === null ? "Refresh activity" : "Load next activity page";
        } catch (reason) {
            if (key === selected) {
                error(reason);
            }
        } finally {
            if (key === selected) {
                busy = false;
                next.disabled = false;
                start.disabled = false;
            }
        }
    }
    next.onclick = () => load();
    start.onclick = () => load(true);
    return {
        update(conversation) {
            const run = conversation?.runs.at(-1),
                selected = run ? `${conversation.id}:${run.id}` : null;
            panel.hidden = !run?.activity;
            if (selected === key) {
                return;
            }
            key = selected;
            generation++;
            after = 0;
            busy = false;
            next.disabled = false;
            start.disabled = false;
            items.replaceChildren();
            status.textContent = "Load a page of retained tool activity.";
            next.textContent = "Load activity page";
        },
    };
}
