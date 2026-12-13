import { sandboxJob as job } from "./job";
import { workspaceCapabilities } from "./workspaces";
import { sequencedCapabilities } from "./sequenced";
import { SandboxWorkspaceError } from "../core/workspaces";
import { SystemJobError } from "@bernouy/system-jobs";
import { capabilitiesFor, defineFeature, z, contractString } from "@bernouy/ulvia-sdk";
import type { SandboxServices } from "../interfaces/Sandbox";
import { SandboxError } from "../core/sandbox";
const define = capabilitiesFor<SandboxServices>();
const text = (maxLength: number) => contractString({ maxLength });
const id = contractString({ format: "uuid", minLength: 36, maxLength: 36 });
const epoch = z.int().min(1).max(Number.MAX_SAFE_INTEGER);
const environment = z.strictObject({
    id,
    epoch,
    profileRef: text(128),
    state: z.enum(["active", "suspended", "failed", "deleted"]),
    createdAt: text(64),
    updatedAt: text(64),
});
const errors = Object.fromEntries(
    ["INVALID_INPUT", "FORBIDDEN", "NOT_FOUND", "STALE_TARGET", "IDEMPOTENCY_CONFLICT", "CORE_UNAVAILABLE"].map(
        (code) => [code, { retryable: code === "CORE_UNAVAILABLE", output: z.strictObject({ message: text(2048) }) }],
    ),
);
const bindings = (name: string, command: boolean) => [
    {
        id: "http",
        transport: "http" as const,
        method: command ? ("POST" as const) : ("QUERY" as const),
        path: `/sandbox/${name.replaceAll(".", "/")}`,
        input: { body: true as const },
        response: {
            successStatuses: [200],
            contentTypes: ["application/json"],
            errorStatuses: {
                INVALID_INPUT: 422,
                FORBIDDEN: 403,
                NOT_FOUND: 404,
                STALE_TARGET: 409,
                IDEMPOTENCY_CONFLICT: 409,
                CORE_UNAVAILABLE: 503,
            },
        },
    },
];
const create = define({
    id: "environments.create",
    access: "admin",
    description:
        "Create an isolated Provider-owned JavaScript environment from an admitted profile. No host paths, credentials or arbitrary image names are accepted.",
    behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
    input: z.strictObject({ environmentId: id, profileRef: text(128) }),
    output: environment,
    errors,
    bindings: bindings("environments.create", true),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.sandbox.authorize(context),
    execute: ({ context, input, services }) => services.sandbox.create(context, input),
});
const get = define({
    id: "environments.get",
    access: "admin",
    description: "Read owned environment metadata without booting or waking compute.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: z.strictObject({ environmentId: id }),
    output: environment,
    errors,
    bindings: bindings("environments.get", false),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.sandbox.authorize(context),
    execute: ({ context, input, services }) => services.sandbox.get(context, input.environmentId),
});
const remove = define({
    id: "environments.delete",
    access: "admin",
    description: "Terminate owned environment compute and fence its epoch before deletion is confirmed.",
    behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
    input: z.strictObject({ environmentId: id, expectedEpoch: epoch }),
    output: z.strictObject({ deleted: z.boolean() }),
    errors,
    bindings: bindings("environments.delete", true),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.sandbox.authorize(context),
    execute: ({ context, input, services }) => services.sandbox.remove(context, input),
});
const start = define({
    id: "executions.start",
    access: "admin",
    description:
        "Queue one bounded JavaScript execution in an owned environment epoch. Poll executions.get; submission is not completion. An interrupted effect is never automatically replayed.",
    behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
    input: z.strictObject({ executionId: id, environmentId: id, expectedEpoch: epoch, code: text(16384) }),
    output: job,
    errors,
    bindings: bindings("executions.start", true),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.sandbox.authorize(context),
    execute: ({ context, input, services }) => services.sandbox.start(context, input),
});
const execution = define({
    id: "executions.get",
    access: "admin",
    description: "Read the owned execution result, state and bounded JSON logs without rerunning code.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: z.strictObject({ executionId: id }),
    output: job,
    errors,
    bindings: bindings("executions.get", false),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.sandbox.authorize(context),
    execute: ({ context, input, services }) => services.sandbox.execution(context, input.executionId),
});
export const sandboxFeature = defineFeature({
    contractId: "ulvia/sandbox",
    version: "1.2.0",
    publisherId: "ulvia",
    name: "Sandbox",
    description: "Provider-owned isolated JavaScript environments and durable bounded executions.",
    catalogue: { icon: "box", categories: ["infrastructure"] },
    documents: new URL("../../docs/", import.meta.url),
    capabilities: [create, get, remove, start, execution, ...workspaceCapabilities, ...sequencedCapabilities],
    mapError: (cause) => ({
        code:
            cause instanceof SandboxError || cause instanceof SystemJobError || cause instanceof SandboxWorkspaceError
                ? cause.code
                : "CORE_UNAVAILABLE",
        output: { message: "The sandbox request could not be completed." },
    }),
});
export type { SandboxServices } from "../interfaces/Sandbox";

export { workspaceView as sandboxWorkspaceSchema } from "./workspaceSchema";
