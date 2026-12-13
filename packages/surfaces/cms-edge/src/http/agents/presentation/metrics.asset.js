/** Display only retained run evidence. Missing measurements stay explicitly unavailable. */
export function runMetrics() {
    const $ = (id) => document.getElementById(id);
    let run;
    const data = (type) => {
        try {
            return JSON.parse(run?.events.find((event) => event.type === type)?.text ?? "null");
        } catch {
            return null;
        }
    };
    const elapsed = () => {
        const start = run?.events.find((event) => event.type === "run.started")?.at;
        const end =
            run?.state === "running" ? null : run?.events.findLast((event) => event.type === "run.finished")?.at;
        if (!start || (run.state !== "running" && !end)) {
            $("run-elapsed").textContent = "—";
            return;
        }
        const seconds = Math.max(0, Math.floor(((end ? Date.parse(end) : Date.now()) - Date.parse(start)) / 1000));
        $("run-elapsed").textContent = seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`;
    };
    setInterval(() => {
        if (!document.hidden && run?.state === "running") {
            elapsed();
        }
    }, 1000);
    const labels = {
        running: "Working",
        succeeded: "Complete",
        blocked: "Blocked",
        needs_input: "Needs input",
        paused: "Paused",
        uncertain: "Check outcome",
        failed: "Failed",
        cancelled: "Stopped",
    };
    return (conversation) => {
        run = conversation?.runs.at(-1);
        const inspected =
            run?.state === "uncertain" && run.events.some((event) => event.type === "uncertainty.acknowledged");
        $("run-state").textContent = inspected ? "Outcome inspected" : (labels[run?.state] ?? "Ready");
        $("run-state").dataset.state = run?.state ?? "ready";
        $("run-detail").textContent = run
            ? `${run.steps} execution steps${run.usageUncertain ? " · usage incomplete" : ""}`
            : "Send a message to begin";
        const partialActivity = run?.events.some((event) => event.type === "activity.preview-limit");
        $("run-calls").textContent = run?.activity
            ? String(run.activity.toolCalls)
            : `${partialActivity ? "≥ " : ""}${run?.events.filter((event) => event.type === "capability.request").length ?? 0}`;
        $("run-model").textContent = data("model.selected")?.name ?? "Not reported";
        for (const kind of ["input", "output"]) {
            $(`tokens-${kind}`).textContent = (run?.usage[kind] ?? 0).toLocaleString();
        }
        const maximum = data("run.started")?.limits?.maxTokens;
        const known = (run?.usage.input ?? 0) + (run?.usage.output ?? 0);
        $("token-progress").hidden = !maximum;
        $("token-progress").value = maximum ? Math.min(100, (100 * known) / maximum) : 0;
        $("token-budget").textContent = maximum
            ? `${((100 * known) / maximum).toFixed(1)}% of ${maximum.toLocaleString()} run tokens${run.usageUncertain ? " · additional usage unknown" : ""}`
            : maximum === null
              ? "No global token ceiling · usage tracked"
              : run
                ? "Token limit not reported for this run"
                : "No run yet";
        if (run?.events.some((event) => event.type === "inference.reconciled")) {
            $("token-budget").textContent += " · recovery accounting included; exact usage may be unavailable";
        }
        elapsed();
    };
}
