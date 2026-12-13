import { capabilitiesFor, z } from "@bernouy/ulvia-sdk";
import { sandboxWorkspaceSchema } from "@bernouy/sandbox-service/feature";
import { errors, binding } from "./bindings";
import { id, revision } from "../schemas/public";
import type { AgentServices } from "../interfaces/Agents";
const define = capabilitiesFor<AgentServices>();
const output = z.strictObject({
    conversationRevision: revision,
    available: z.boolean(),
    workspace: sandboxWorkspaceSchema.nullable(),
    operation: z
        .strictObject({
            action: z.enum(["suspend", "delete", "recover"]),
            expectedIncarnation: revision,
            expectedRevision: revision.nullable(),
        })
        .nullable(),
});
export const agentWorkspaceCapabilities = [
    define({
        id: "workspaces.recover",
        access: "admin",
        description:
            "Explicitly recover this private conversation's interrupted workspace from its latest retained disk. Acknowledge loss of memory and processes; uncertain CMS actions remain uncertain and are never repeated.",
        behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
        input: z.strictObject({
            conversationId: id,
            expectedIncarnation: revision,
            expectedRevision: revision,
            acknowledgeMemoryLoss: z.boolean(),
        }),
        output,
        errors,
        bindings: binding("workspaces.recover", true),
        docs: ["workspaces.md"],
        authorize: ({ context, services }) => services.agents.authorize(context),
        execute: ({ context, input, services }) => services.agents.workspace(context, "recover", input),
    }),
    define({
        id: "workspaces.get",
        access: "admin",
        description:
            "Inspect the current administrator's conversation workspace without allocating or waking it. available=false means no instance worker allocation; workspace=null means no workspace has been created.",
        behavior: { effect: "query", execution: "sync", sensitive: true },
        input: z.strictObject({ conversationId: id }),
        output,
        errors,
        bindings: binding("workspaces.get", false),
        docs: ["workspaces.md"],
        authorize: ({ context, services }) => services.agents.authorize(context),
        execute: ({ context, input, services }) => services.agents.workspace(context, "get", input),
    }),
    define({
        id: "workspaces.suspend",
        access: "admin",
        description:
            "Save and stop this private conversation's idle workspace, retaining files and JavaScript state. A running conversation refuses.",
        behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
        input: z.strictObject({ conversationId: id, expectedIncarnation: revision }),
        output,
        errors,
        bindings: binding("workspaces.suspend", true),
        docs: ["workspaces.md"],
        authorize: ({ context, services }) => services.agents.authorize(context),
        execute: ({ context, input, services }) => services.agents.workspace(context, "suspend", input),
    }),
    define({
        id: "workspaces.delete",
        access: "admin",
        description:
            "Permanently delete this private conversation's workspace using its current incarnation and revision. Conversation and CMS content remain independent; uncertain business actions are not undone.",
        behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
        input: z.strictObject({ conversationId: id, expectedIncarnation: revision, expectedRevision: revision }),
        output,
        errors,
        bindings: binding("workspaces.delete", true),
        docs: ["workspaces.md"],
        authorize: ({ context, services }) => services.agents.authorize(context),
        execute: ({ context, input, services }) => services.agents.workspace(context, "delete", input),
    }),
];
