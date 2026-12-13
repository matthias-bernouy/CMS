import type { TaskObservation } from "@bernouy/agent-runtime";
function text(value: unknown, depth = 0): string {
    if (depth > 8) {
        return "[Nested tool structure omitted; inspect the original result.]";
    }
    if (typeof value === "string") {
        try {
            return text(JSON.parse(value), depth + 1);
        } catch {
            return value;
        }
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
        const record = value as Record<string, unknown>;
        if (Array.isArray(record.logs)) {
            const { logs, ...metadata } = record;
            return [
                JSON.stringify(metadata),
                ...(logs as unknown[]).slice(0, 128).map((value) => text(value, depth + 1)),
            ].join("\n");
        }
        if (typeof record.content === "string") {
            const { content, ...metadata } = record;
            return `${JSON.stringify(metadata)}\nDocument content:\n${content}`;
        }
        if (typeof record.output === "string" && Object.hasOwn(record, "error")) {
            const { output, ...metadata } = record;
            return `${JSON.stringify(metadata)}\nExecution output:\n${text(output, depth + 1)}`;
        }
    }
    return JSON.stringify(value) ?? String(value);
}
/** Human-readable untrusted evidence avoids repeatedly escaping Markdown and serialized source examples. */
export function evidence(observations: readonly TaskObservation[]) {
    return observations
        .map((observation) =>
            "review" in observation
                ? `PRIOR REVIEW (untrusted evidence):\n${observation.review}`
                : `EXECUTION ${observation.executionId}\nExecuted source:\n${observation.code}\nUNTRUSTED TOOL OUTPUT:\n${text(observation.output)}\nEND EXECUTION ${observation.executionId}`,
        )
        .join("\n\n");
}
