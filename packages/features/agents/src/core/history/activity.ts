import type { AgentConversation, AgentEvent, AgentRun } from "../../interfaces/Agents";
const markerType = "activity.preview-limit";
const maximumPreviewBytes = 416 * 1024;
/** Activity is a bounded UI projection. Exhausting it must never mask a tool outcome or prevent finalization. */
export function appendActivity(
    conversation: AgentConversation,
    run: AgentRun,
    type: string,
    text: string,
    durable = false,
) {
    if (durable) {
        const event = {
            at: new Date().toISOString(),
            type,
            text:
                text.length > 1024
                    ? `${text.slice(0, 940)}\n[Activity excerpt; use paginated history for retained details.]`
                    : text,
        };
        run.activity ??= { events: 0, toolCalls: 0, lastAt: event.at, latestType: type, progress: null };
        run.activity.events++;
        run.activity.toolCalls += type === "sdk.request" ? 1 : 0;
        run.activity.lastAt = event.at;
        run.activity.latestType = type;
        if (type === "progress") {
            run.activity.progress = text.slice(0, 512);
        }
        const retained = new Set(["run.started", "model.selected", "uncertainty.acknowledged", "inference.reconciled"]);
        const metadata = run.events.filter((item) => retained.has(item.type) && item.type !== type);
        const tail = run.events.filter((item) => !retained.has(item.type)).slice(-29);
        run.events = [...metadata, ...tail, event];
        return;
    }
    const marker = run.events.find((event) => event.type === markerType);
    const limitedText = `Activity preview limit reached. Task state and final result continue to be recorded.\nLatest activity: ${type}${type === "progress" ? `\n${text.slice(0, 512)}` : ""}`;
    if (marker) {
        marker.at = new Date().toISOString();
        marker.text = limitedText;
        return;
    }
    const event: AgentEvent = {
        at: new Date().toISOString(),
        type,
        text:
            text.length > 8192
                ? `${text.slice(0, 8100)}\n[Event truncated. Inspect the resource for complete current state.]`
                : text,
    };
    const bytes = new TextEncoder().encode(JSON.stringify(conversation)).byteLength;
    if (
        run.events.length >= 253 ||
        bytes + new TextEncoder().encode(JSON.stringify(event)).byteLength + 1 > maximumPreviewBytes
    ) {
        run.events.push({
            at: event.at,
            type: markerType,
            text: limitedText,
        });
        return;
    }
    run.events.push(event);
}
