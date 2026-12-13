import { diagnosticsCapabilities } from "../diagnostics/feature";
import { errors, binding } from "./bindings";
import { agentWorkspaceCapabilities } from "./workspaces";
import { acknowledge } from "./acknowledgements";
import { history, archiveCapabilities } from "./history";
import { capabilitiesFor, defineFeature, z } from "@bernouy/ulvia-sdk";
import type { AgentServices } from "../interfaces/Agents";
import { taskGrants } from "../schemas/grants";
import { AgentError } from "../core/agents";
import { id, revision, text, run, conversation, legacyRun, legacyConversation } from "../schemas/public";
const define = capabilitiesFor<AgentServices>();
function legacy(value: z.infer<typeof conversation>) {
    if (value.runs.some((run) => run.steps > 256)) {
        throw new AgentError("INVALID_INPUT", "Use conversations.inspect for durable task progress.");
    }
    return legacyConversation.parse({ ...value, runs: value.runs.map(({ activity: _activity, ...run }) => run) });
}
const create = define({
    id: "conversations.create",
    access: "admin",
    description:
        "Create a private conversation in this CMS instance. The caller supplies a new UUID; ownership comes only from current verified administrator authority.",
    behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
    input: z.strictObject({ id, title: text(160) }),
    output: legacyConversation,
    errors,
    bindings: binding("conversations.create", true),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.agents.authorize(context),
    execute: async ({ context, input, services }) => legacy(await services.agents.create(context, input)),
});
const get = define({
    id: "conversations.get",
    access: "admin",
    description: "Read only the current administrator's conversation and bounded retained messages, runs and events.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: z.strictObject({ conversationId: id }),
    output: legacyConversation,
    errors,
    bindings: binding("conversations.get", false),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.agents.authorize(context),
    execute: async ({ context, input, services }) => legacy(await services.agents.get(context, input.conversationId)),
});
const list = define({
    id: "conversations.list",
    access: "admin",
    description:
        "List the current administrator's conversations using an owner-bound indexed cursor; no other user's transcript is visible.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: z.strictObject({ cursor: id.optional(), limit: z.int().min(1).max(50).optional() }),
    output: z.strictObject({
        items: z
            .array(conversation.pick({ id: true, revision: true, title: true, createdAt: true, updatedAt: true }))
            .max(50),
        nextCursor: id.nullable(),
    }),
    errors,
    bindings: binding("conversations.list", false),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.agents.authorize(context),
    execute: ({ context, input, services }) => services.agents.list(context, input),
});
const send = define({
    id: "runs.create",
    access: "admin",
    description:
        "Accept a message and start one durable conversational run. Return immediately; inspect the conversation to follow actual progress. Never automatically replay an uncertain action.",
    behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
    input: z.strictObject({
        conversationId: id,
        expectedRevision: revision,
        message: text(8000),
        grants: taskGrants.optional(),
    }),
    output: legacyRun,
    errors,
    bindings: binding("runs.create", true),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.agents.authorize(context),
    execute: ({ context, input, services }) => services.agents.send(context, input),
});
const cancel = define({
    id: "runs.cancel",
    access: "admin",
    description:
        "Request cancellation of the current administrator's run. Cancellation cannot undo already submitted external effects.",
    behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
    input: z.strictObject({ conversationId: id, runId: id }),
    output: z.strictObject({ requested: z.boolean() }),
    errors,
    bindings: binding("runs.cancel", true),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.agents.authorize(context),
    execute: ({ context, input, services }) => services.agents.cancel(context, input),
});
export const conversationCapabilities = [create, get, list, send, cancel];
const durableCapabilities = [
    define({
        ...create,
        id: "conversations.open",
        output: conversation,
        bindings: binding("conversations.open", true),
        execute: ({ context, input, services }) => services.agents.create(context, input),
    }),
    define({
        ...get,
        id: "conversations.inspect",
        output: conversation,
        bindings: binding("conversations.inspect", false),
        execute: ({ context, input, services }) => services.agents.get(context, input.conversationId),
    }),
    define({ ...send, id: "runs.start", output: run, bindings: binding("runs.start", true) }),
];
export const agentsFeature = defineFeature({
    contractId: "ulvia/agents",
    version: "2.3.0",
    publisherId: "ulvia",
    name: "Instance agents",
    description:
        "Private conversational agents using retained task authority and live SDK discovery through the Gateway.",
    catalogue: { icon: "messages-square", categories: ["administration"] },
    documents: new URL("../../docs/", import.meta.url),
    capabilities: [
        ...conversationCapabilities,
        ...durableCapabilities,
        ...agentWorkspaceCapabilities,
        acknowledge,
        history,
        ...archiveCapabilities,
        ...diagnosticsCapabilities,
    ],
    mapError: (cause) => ({
        code: cause instanceof AgentError ? cause.code : "CORE_UNAVAILABLE",
        output: { message: "The agent request could not be completed." },
    }),
});
export type { AgentServices } from "../interfaces/Agents";
