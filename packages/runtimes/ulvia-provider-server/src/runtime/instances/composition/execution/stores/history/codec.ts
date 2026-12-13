import { z } from "@bernouy/ulvia-sdk";
import type { AgentEvent } from "@bernouy/agents";
import type { FieldCrypto, EncryptedBlob } from "@bernouy/envelope-crypto";
export const pageSize = 16;
const events = z
    .array(z.strictObject({ at: z.string().max(64), type: z.string().max(128), text: z.string().max(8192) }))
    .max(pageSize);
export function preview(event: AgentEvent): AgentEvent {
    const value = { ...event, text: event.text.slice(0, 8192) };
    while (Buffer.byteLength(JSON.stringify(value)) > 8192) {
        value.text = value.text.slice(0, Math.floor(value.text.length * 0.8));
    }
    if (value.text.length < event.text.length) {
        value.text =
            value.text.slice(0, -80) + "\n[Activity excerpt; inspect the saved resource or recent execution evidence.]";
    }
    return value;
}
export function historyCodec(crypto: FieldCrypto, scope: string) {
    return {
        pack: async (
            owner: string,
            conversationId: string,
            runId: string,
            page: number,
            kind: string,
            revision: number,
            value: AgentEvent[],
        ) =>
            crypto.encrypt(
                JSON.stringify({
                    binding: [scope, owner, conversationId, runId, page, kind, revision],
                    events: events.parse(value),
                }),
            ),
        async unpack(
            owner: string,
            conversationId: string,
            runId: string,
            page: number,
            kind: string,
            revision: number,
            payload: EncryptedBlob,
        ) {
            const value = JSON.parse(await crypto.decrypt(payload));
            if (
                JSON.stringify(value.binding) !==
                JSON.stringify([scope, owner, conversationId, runId, page, kind, revision])
            ) {
                throw new Error("Agent activity binding mismatch");
            }
            return events.parse(value.events);
        },
    };
}
