import { capabilitiesFor, z, contractString } from "@bernouy/ulvia-sdk";
import type { SandboxServices } from "../interfaces/Sandbox";
import {
    workspaceId,
    workspaceRevision,
    workspaceTarget,
    workspaceErrors as errors,
    workspaceBindings as bindings,
} from "./workspaceSchema";
import { sandboxJob } from "./job";
const define = capabilitiesFor<SandboxServices>();
const sequence = define({
    id: "workspaces.executions.next-sequence",
    access: "admin",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    description:
        "Read the next owned execution sequence without waking a workspace. Sequence numbers fence retired execution IDs; this is not execution authority.",
    input: z.strictObject({ workspaceId }),
    output: z.strictObject({ incarnation: workspaceRevision, nextSequence: workspaceRevision }),
    errors,
    bindings: bindings("workspaces.executions.next-sequence", false),
    docs: ["sequenced.md"],
    authorize: ({ context, services }) => services.workspaces.authorize(context),
    execute: ({ context, input, services }) => services.workspaces.sequence(context, input.workspaceId),
});
const start = define({
    id: "workspaces.executions.start-sequenced",
    access: "admin",
    behavior: { effect: "command", execution: "sync", sensitive: true, idempotency: "keyed" },
    description:
        "Queue code with the exact next sequence and current incarnation. First sequence explicitly opts an existing workspace into bounded receipt retention without replacing its files or VM. Older sequences never execute again; unknown receipts remain pinned.",
    input: workspaceTarget.extend({
        executionId: workspaceId,
        sequence: workspaceRevision,
        code: contractString({ minLength: 1, maxLength: 16384 }),
    }),
    output: sandboxJob,
    errors,
    bindings: bindings("workspaces.executions.start-sequenced", true),
    docs: ["sequenced.md"],
    authorize: ({ context, services }) => services.workspaces.authorize(context),
    execute: ({ context, input, services }) => services.workspaces.start(context, input),
});
export const sequencedCapabilities = [sequence, start];
