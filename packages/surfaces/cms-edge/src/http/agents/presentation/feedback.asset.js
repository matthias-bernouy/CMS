/** Feedback is a separate command; submitting it never acknowledges or restarts a run. */
export function feedbackPanel({ call, current, error }) {
    const form = document.querySelector("#feedback-form");
    const section = document.querySelector("#diagnostics");
    const status = document.querySelector("#feedback-status");
    let pending = false,
        selectedId,
        runsKey;
    form.onsubmit = async (event) => {
        event.preventDefault();
        const conversation = current(),
            run = conversation?.runs.find((item) => item.id === form.elements.runId.value);
        if (!run || pending) {
            return;
        }
        pending = true;
        form.querySelector("button").disabled = true;
        try {
            await call("feedback.create", {
                id: crypto.randomUUID(),
                conversationId: conversation.id,
                runId: run.id,
                observedRevision: conversation.revision,
                rating: form.elements.rating.value,
                comment: form.elements.comment.value,
                expected: form.elements.expected.value,
            });
            if (current()?.id === conversation.id) {
                status.textContent = "Feedback saved privately with this run.";
                form.reset();
            }
        } catch (reason) {
            error(reason);
        } finally {
            pending = false;
            form.querySelector("button").disabled = false;
        }
    };
    document.querySelector("#export-diagnostics").onclick = async () => {
        const conversation = current();
        if (!conversation || pending) {
            return;
        }
        pending = true;
        try {
            const receipt = await call("exports.create", {
                id: crypto.randomUUID(),
                conversationId: conversation.id,
                expectedRevision: conversation.revision,
            });
            const manifest = await call("exports.get", { id: receipt.id, conversationId: conversation.id }, true);
            const bytes = new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(bytes),
                link = document.createElement("a");
            link.href = url;
            link.download = `ulvia-diagnostics-${manifest.id}.json`;
            link.click();
            URL.revokeObjectURL(url);
            if (current()?.id === conversation.id) {
                status.textContent = `Manifest saved. Coverage: ${manifest.coverage}; ${manifest.gaps} capture gaps. Evidence is available through the diagnostic capabilities.`;
            }
        } catch (reason) {
            error(reason);
        } finally {
            pending = false;
        }
    };
    return {
        update(conversation, supported) {
            section.hidden = !supported || !conversation?.runs.length;
            if (selectedId !== conversation?.id) {
                form.reset();
                status.textContent = "";
                selectedId = conversation?.id;
            }
            const key = JSON.stringify([conversation?.id, conversation?.runs.map(({ id, state }) => [id, state])]);
            if (runsKey === key) {
                return;
            }
            runsKey = key;
            const previous = form.elements.runId.value;
            form.elements.runId.replaceChildren(
                ...(conversation?.runs ?? []).map((run) => {
                    const option = document.createElement("option");
                    option.value = run.id;
                    option.textContent = `${run.id.slice(0, 8)} · ${run.state}`;
                    return option;
                }),
            );
            form.elements.runId.value = conversation?.runs.some((run) => run.id === previous)
                ? previous
                : (conversation?.runs.at(-1)?.id ?? "");
        },
    };
}
