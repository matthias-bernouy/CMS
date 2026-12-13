import type { WorkflowDefinition } from "@bernouy/workflows";
import type { Db } from "mongodb";
import { expect } from "bun:test";

export const draft = {
    title: "Native form",
    locale: "en",
    accessMode: "public",
    retentionDays: 1,
    fields: [{ id: "message", kind: "text", label: "Message", required: true, minLength: 1, maxLength: 64 }],
    messages: { success: "Received", closed: "Closed" },
};
export function formWorkflow(formId: string): WorkflowDefinition {
    return {
        format: "ulvia-workflow/v1",
        parametersSchema: { type: "object", properties: {}, required: [] },
        inputSchema: { type: "object", properties: {}, required: [] },
        outputSchema: { type: "boolean" },
        trigger: {
            kind: "event",
            contractId: "ulvia/cms.forms",
            eventType: "submission.created",
            filter: { kind: "literal", value: { formId } },
        },
        entry: "has-data",
        steps: [
            {
                id: "has-data",
                kind: "condition",
                test: { kind: "exists", value: { kind: "trigger", path: "/data" } },
                then: "create",
                otherwise: null,
            },
            {
                id: "create",
                kind: "call",
                target: { contractId: "ulvia/cms.content", capabilityId: "pages.create" },
                input: {
                    kind: "object",
                    fields: {
                        path: { kind: "literal", value: "/native-form-result" },
                        title: { kind: "trigger", path: "/data/answers/message" },
                    },
                },
                next: null,
                onError: {},
            },
        ],
        output: { kind: "literal", value: true },
    };
}
export async function awaitPublication(db: Db, receiptId: string, accepted: boolean) {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
        const row = await db.collection("form_submissions").findOne({ _id: receiptId } as never, {
            projection: { "record.event.state": 1, "record.event.attempts": 1 },
        });
        const event = row?.record.event;
        if (accepted ? event?.state === "accepted" : event?.attempts > 0 && event?.state === "pending") {
            expect(event.attempts).toBeGreaterThan(0);
            return;
        }
        await Bun.sleep(100);
    }
    throw new Error("Native Forms publication did not settle before its bounded deadline");
}
