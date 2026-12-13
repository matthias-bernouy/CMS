import { capabilitiesFor, z, contractString } from "@bernouy/ulvia-sdk";
import type { SandboxServices } from "../interfaces/Sandbox";
import {
    workspaceView,
    workspaceId,
    workspaceRevision,
    workspaceTarget,
    workspaceErrors as errors,
    workspaceBindings as bindings,
} from "./workspaceSchema";
import { sandboxJob } from "./job";
const define = capabilitiesFor<SandboxServices>();
const command = {
    effect: "command" as const,
    execution: "sync" as const,
    idempotency: "keyed" as const,
    sensitive: true,
};
const query = { effect: "query" as const, execution: "sync" as const, sensitive: true };
const create = define({
    id: "workspaces.create",
    access: "admin",
    behavior: command,
    description:
        "Create a private durable workspace on an operator-admitted worker. Caller-supplied UUID does not grant ownership. Resource admission may refuse without creating compute.",
    input: z.strictObject({ workspaceId }),
    output: workspaceView,
    errors,
    bindings: bindings("workspaces.create", true),
    docs: ["workspaces.md"],
    authorize: ({ context, services }) => services.workspaces.authorize(context),
    execute: ({ context, input, services }) => services.workspaces.create(context, input),
});
const get = define({
    id: "workspaces.get",
    access: "admin",
    behavior: query,
    description:
        "Read owned workspace metadata and saved generation without waking compute or resetting its idle deadline.",
    input: z.strictObject({ workspaceId }),
    output: workspaceView,
    errors,
    bindings: bindings("workspaces.get", false),
    docs: ["workspaces.md"],
    authorize: ({ context, services }) => services.workspaces.authorize(context),
    execute: ({ context, input, services }) => services.workspaces.get(context, input.workspaceId),
});
const list = define({
    id: "workspaces.list",
    access: "admin",
    behavior: query,
    description:
        "List bounded owner-private workspace metadata. Foreign cursors, IDs and another Provider installation cannot expose resources.",
    input: z.strictObject({
        cursor: contractString({ maxLength: 2048 }).optional(),
        limit: z.int().min(1).max(50).optional(),
    }),
    output: z.strictObject({
        items: z.array(workspaceView).max(50),
        nextCursor: contractString({ maxLength: 2048 }).nullable(),
    }),
    errors,
    bindings: bindings("workspaces.list", false),
    docs: ["workspaces.md"],
    authorize: ({ context, services }) => services.workspaces.authorize(context),
    execute: ({ context, input, services }) => services.workspaces.list(context, input),
});
const suspend = define({
    id: "workspaces.suspend",
    access: "admin",
    behavior: command,
    description:
        "Save a coherent encrypted disk/memory generation and confirm compute stop. Refuse busy or stale work; unknown physical stop retains its reservation.",
    input: workspaceTarget,
    output: workspaceView,
    errors,
    bindings: bindings("workspaces.suspend", true),
    docs: ["workspaces.md"],
    authorize: ({ context, services }) => services.workspaces.authorize(context),
    execute: ({ context, input, services }) => services.workspaces.suspend(context, input),
});
const resume = define({
    id: "workspaces.resume",
    access: "admin",
    behavior: command,
    description:
        "Restore the exact saved workspace on its assigned worker and allocate a new incarnation. Never replace incompatible or corrupt state with an empty workspace.",
    input: workspaceTarget,
    output: workspaceView,
    errors,
    bindings: bindings("workspaces.resume", true),
    docs: ["workspaces.md"],
    authorize: ({ context, services }) => services.workspaces.authorize(context),
    execute: ({ context, input, services }) => services.workspaces.resume(context, input),
});
const remove = define({
    id: "workspaces.delete",
    access: "admin",
    behavior: command,
    description:
        "Explicitly delete the owned workspace, its disk and snapshots after confirmed physical stop. Require the current observed revision; run completion does not invoke this operation.",
    input: workspaceTarget.extend({ expectedRevision: workspaceRevision }),
    output: workspaceView,
    errors,
    bindings: bindings("workspaces.delete", true),
    docs: ["workspaces.md"],
    authorize: ({ context, services }) => services.workspaces.authorize(context),
    execute: ({ context, input, services }) => services.workspaces.remove(context, input),
});
const start = define({
    id: "workspaces.executions.start",
    access: "admin",
    behavior: command,
    description:
        "Queue bounded JavaScript in the current active workspace incarnation. Guest programs share this workspace's limits. Unknown effects are never automatically replayed.",
    input: workspaceTarget.extend({
        executionId: workspaceId,
        code: contractString({ minLength: 1, maxLength: 16384 }),
    }),
    output: sandboxJob,
    errors,
    bindings: bindings("workspaces.executions.start", true),
    docs: ["workspaces.md"],
    authorize: ({ context, services }) => services.workspaces.authorize(context),
    execute: ({ context, input, services }) => services.workspaces.start(context, input),
});
const execution = define({
    id: "workspaces.executions.get",
    access: "admin",
    behavior: query,
    description: "Read one owned workspace execution's durable result or uncertainty without dispatching code again.",
    input: z.strictObject({ executionId: workspaceId }),
    output: sandboxJob,
    errors,
    bindings: bindings("workspaces.executions.get", false),
    docs: ["workspaces.md"],
    authorize: ({ context, services }) => services.workspaces.authorize(context),
    execute: ({ context, input, services }) => services.workspaces.execution(context, input.executionId),
});
const recover = define({
    id: "workspaces.recover",
    access: "admin",
    behavior: command,
    description:
        "Explicitly recover an interrupted workspace from its latest retained disk, acknowledging loss of JavaScript memory and child processes. Require the current incarnation and revision. Never repeat an uncertain execution.",
    input: workspaceTarget.extend({ expectedRevision: workspaceRevision, acknowledgeMemoryLoss: z.boolean() }),
    output: workspaceView,
    errors,
    bindings: bindings("workspaces.recover", true),
    docs: ["workspaces.md"],
    authorize: ({ context, services }) => services.workspaces.authorize(context),
    execute: ({ context, input, services }) => services.workspaces.recover(context, input),
});
export const workspaceCapabilities = [create, get, list, suspend, resume, remove, start, execution, recover] as const;
