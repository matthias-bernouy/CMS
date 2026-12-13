import { capabilitiesFor, z } from "@bernouy/ulvia-sdk";
import type { AgentServices } from "../interfaces/Agents";
import { AgentError } from "../core/errors";
import { binding, errors } from "../capabilities/bindings";
import {
    target,
    uuid,
    pageInput,
    page,
    partInput,
    part,
    feedbackInput,
    feedback,
    exportInput,
    exportManifest,
} from "./schemas";
const define = capabilitiesFor<AgentServices>();
const available = (services: AgentServices) => {
    if (!services.diagnostics) {
        throw new AgentError("CORE_UNAVAILABLE");
    }
    return services.diagnostics;
};
export const diagnosticsCapabilities = [
    define({
        id: "feedback.list",
        description: "List the current owner’s retained run feedback with bounded indexed pagination.",
        access: "admin",
        behavior: { effect: "query", execution: "sync", sensitive: true },
        input: target.extend({ cursor: uuid.optional(), limit: z.int().min(1).max(50).optional() }),
        output: z.strictObject({ items: z.array(feedback).max(50), nextCursor: uuid.nullable() }),
        errors,
        bindings: binding("feedback.list", false),
        docs: ["diagnostics.md"],
        authorize: ({ services, context }) => services.agents.authorize(context),
        execute: ({ services, context, input }) => available(services).feedbacks(context, input),
    }),
    define({
        id: "diagnostics.list",
        description:
            "List immutable owner-private evidence metadata with a fixed watermark and explicit gaps. Trace IDs never grant access.",
        access: "admin",
        behavior: { effect: "query", execution: "sync", sensitive: true },
        input: pageInput,
        output: page,
        errors,
        bindings: binding("diagnostics.list", false),
        docs: ["diagnostics.md"],
        authorize: ({ services, context }) => services.agents.authorize(context),
        execute: ({ services, context, input }) => available(services).list(context, input),
    }),
    define({
        id: "diagnostics.read",
        description:
            "Read one bounded UTF-8 part of owned diagnostic evidence, including its content digest. Reassemble parts before parsing JSON.",
        access: "admin",
        behavior: { effect: "query", execution: "sync", sensitive: true },
        input: partInput,
        output: part,
        errors,
        bindings: binding("diagnostics.read", false),
        docs: ["diagnostics.md"],
        authorize: ({ services, context }) => services.agents.authorize(context),
        execute: ({ services, context, input }) => available(services).part(context, input),
    }),
    define({
        id: "feedback.create",
        description:
            "Record a private run rating, comment and expected result. Feedback does not change run state, acknowledge uncertainty or retry any action.",
        access: "admin",
        behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
        input: feedbackInput,
        output: feedback.pick({ id: true, conversationId: true, runId: true, createdAt: true }),
        errors,
        bindings: binding("feedback.create", true),
        docs: ["diagnostics.md"],
        authorize: ({ services, context }) => services.agents.authorize(context),
        execute: async ({ services, context, input }) => {
            const { id, conversationId, runId, createdAt } = await available(services).feedback(context, input);
            return { id, conversationId, runId, createdAt };
        },
    }),
    define({
        id: "exports.create",
        description:
            "Freeze an owned conversation and evidence watermark into a private diagnostic manifest. A revision conflict requires inspection; no agent tool is executed.",
        access: "admin",
        behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
        input: exportInput,
        output: exportManifest.omit({ conversationJson: true }),
        errors,
        bindings: binding("exports.create", true),
        docs: ["diagnostics.md"],
        authorize: ({ services, context }) => services.agents.authorize(context),
        execute: async ({ services, context, input }) => {
            const { conversationJson: _conversation, ...receipt } = await available(services).createExport(
                context,
                input,
            );
            return receipt;
        },
    }),
    define({
        id: "exports.get",
        description:
            "Read a private frozen diagnostic manifest. Page diagnostics.list through its recorded watermark and fetch diagnostics.read parts; missing evidence remains explicit.",
        access: "admin",
        behavior: { effect: "query", execution: "sync", sensitive: true },
        input: target.extend({ id: uuid }),
        output: exportManifest,
        errors,
        bindings: binding("exports.get", false),
        docs: ["diagnostics.md"],
        authorize: ({ services, context }) => services.agents.authorize(context),
        execute: ({ services, context, input }) => available(services).getExport(context, input),
    }),
];
