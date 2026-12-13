import { capabilitiesFor, z } from "@bernouy/ulvia-sdk";
import type { AgentServices } from "../interfaces/Agents";
import { event, id, revision, conversation } from "../schemas/public";
import { binding, errors } from "./bindings";
const define = capabilitiesFor<AgentServices>();
const pageInput = z.strictObject({
    conversationId: id,
    runId: id,
    after: z.int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    limit: z.int().min(1).max(50).optional(),
});
export const history = define({
    id: "events.list",
    access: "admin",
    description:
        "Read an owner-scoped page of retained activity for one run. Sequence cursors do not grant access. truncated=true reports an expired prefix; task execution and checkpoints are independent of history retention.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: pageInput,
    output: z.strictObject({
        items: z.array(event.extend({ sequence: z.int().min(1).max(Number.MAX_SAFE_INTEGER) })).max(50),
        nextCursor: z.int().min(1).max(Number.MAX_SAFE_INTEGER).nullable(),
        earliestSequence: z.int().min(1).max(Number.MAX_SAFE_INTEGER).nullable(),
        truncated: z.boolean(),
    }),
    errors,
    bindings: binding("events.list", false),
    docs: ["history.md"],
    authorize: ({ context, services }) => services.agents.authorize(context),
    execute: ({ context, input, services }) => services.agents.events(context, input),
});

export const archiveCapabilities = [
    define({
        access: history.access,
        behavior: history.behavior,
        docs: ["history.md"],
        errors,
        authorize: ({ context, services }) => services.agents.authorize(context),
        id: "conversations.archive",
        description:
            "Read one immutable earlier conversation window. Use the returned opaque cursor to browse snapshots, which may overlap.",
        input: z.strictObject({ conversationId: id, cursor: revision.optional() }),
        output: z.strictObject({ window: conversation.nullable(), nextCursor: revision.nullable() }),
        bindings: binding("conversations.archive", false),
        execute: ({ context, input, services }) => services.agents.archive(context, input),
    }),
    define({
        access: history.access,
        behavior: history.behavior,
        docs: ["history.md"],
        errors,
        authorize: ({ context, services }) => services.agents.authorize(context),
        id: "events.archived",
        output: history.output,
        description: "Read retained activity for a run belonging to an archived window, selected by its revision.",
        input: pageInput.extend({ windowRevision: revision }),
        bindings: binding("events.archived", false),
        execute: ({ context, input, services }) => services.agents.events(context, input),
    }),
];
