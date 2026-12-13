import { createHash } from "node:crypto";
import type { TaskObservation } from "@bernouy/agent-runtime";
const digest = (value: string) => `sha256:${createHash("sha256").update(value).digest("hex")}`;
/** Full source/results remain in encrypted execution jobs. The latest result must remain readable for the next decision. */
export function compactEvidence(
    observations: readonly TaskObservation[],
    maximum: number,
    durable = false,
): TaskObservation[] {
    const result = structuredClone(durable ? observations.slice(-64) : [...observations]);
    const target = Math.floor(maximum * 0.6);
    const length = () => JSON.stringify(result).length;
    const archive = (index: number, preview: number) => {
        const item = result[index]!;
        if ("review" in item) {
            result[index] = { review: `${item.review.slice(0, 800)} [Earlier review excerpt; ${digest(item.review)}]` };
            return;
        }
        let previous: Record<string, unknown> | undefined;
        try {
            const value = JSON.parse(item.output);
            if (value.archived === true) {
                previous = value;
            }
        } catch {}
        result[index] = {
            executionId: item.executionId,
            code: "// Executed source is archived; do not replay it.",
            output: JSON.stringify(
                previous
                    ? { ...previous, preview: String(previous.preview ?? "").slice(0, preview) }
                    : {
                          archived: true,
                          executionId: item.executionId,
                          codeDigest: digest(item.code),
                          outputDigest: digest(item.output),
                          preview: item.output.slice(0, preview),
                      },
            ),
        };
    };
    // Prefer two complete recent results; never discard the just-read guide before the model can use it.
    for (let index = 0; index < result.length - 2 && length() > target; index++) {
        archive(index, 1000);
    }
    for (let index = 0; index < result.length - 1 && length() > maximum; index++) {
        archive(index, 256);
    }
    for (let index = 0; index < result.length - 1 && length() > maximum; index++) {
        archive(index, 0);
    }
    if (durable && result.length && length() > maximum) {
        for (let preview = Math.floor(maximum / 8); length() > maximum; preview = Math.floor(preview / 2)) {
            archive(result.length - 1, preview);
            if (!preview) {
                break;
            }
        }
    }
    if (length() > maximum) {
        throw new Error("Latest execution evidence does not fit the context budget");
    }
    return result;
}

/** A bounded model projection does not turn a successfully executed operation into an ambiguous failure. */
export function executionEvidence(result: unknown, executionId: string): string {
    const text = JSON.stringify(result);
    if (text.length <= 40000) {
        return text;
    }
    const value = result && typeof result === "object" ? (result as Record<string, unknown>) : {};
    const projection = {
        excerpt: true,
        executionId,
        outputDigest: digest(text),
        output: String(value.output ?? text).slice(0, 32000),
        error:
            value.error == null
                ? null
                : (typeof value.error === "string" ? value.error : JSON.stringify(value.error)).slice(0, 2048),
        note: "Output excerpt. Inspect saved files or read a smaller range; never replay the operation to recover output.",
    };
    while (JSON.stringify(projection).length > 40000) {
        projection.output = projection.output.slice(0, Math.floor(projection.output.length * 0.8));
    }
    return JSON.stringify(projection);
}

/** Retain the current request verbatim and bound earlier transcript excerpts separately from working memory. */
export function conversationEvidence(messages: readonly { role: string; text: string }[]) {
    const recent = messages.slice(-12).map((message, index, all) => ({
        ...message,
        text:
            index === all.length - 1
                ? message.text
                : message.text.length > 1200
                  ? `[Earlier message excerpt] ${message.text.slice(-1200)}`
                  : message.text,
    }));
    while (recent.length > 1 && JSON.stringify(recent).length > 20000) {
        recent.shift();
    }
    return JSON.stringify(recent);
}
