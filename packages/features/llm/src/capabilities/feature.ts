import { capabilitiesFor, defineFeature, z, contractString, contractBinary } from "@bernouy/ulvia-sdk";
import { SystemJobError } from "@bernouy/system-jobs";
import type { LlmServices } from "../interfaces/Llm";
const define = capabilitiesFor<LlmServices>();
const text = (maxLength: number) => contractString({ maxLength });
const id = contractString({ format: "uuid", minLength: 36, maxLength: 36 });
const revision = z.int().min(1).max(Number.MAX_SAFE_INTEGER);
const model = z.strictObject({
    ref: text(193),
    name: text(128),
    ready: z.boolean(),
    reason: text(512).nullable(),
    structured: z.boolean(),
    images: z.boolean(),
});
const job = z.strictObject({
    id,
    kind: text(128),
    revision,
    state: z.enum(["queued", "running", "succeeded", "failed", "uncertain", "cancelled"]),
    createdAt: text(64),
    updatedAt: text(64),
    deadlineAt: text(64),
    outputJson: text(262144).nullable(),
    error: z.strictObject({ code: text(128), message: text(2048) }).nullable(),
});
const errors = Object.fromEntries(
    ["INVALID_INPUT", "FORBIDDEN", "NOT_FOUND", "IDEMPOTENCY_CONFLICT", "CORE_UNAVAILABLE"].map((code) => [
        code,
        { retryable: code === "CORE_UNAVAILABLE", output: z.strictObject({ message: text(2048) }) },
    ]),
);
const bindings = (name: string, command: boolean) => [
    {
        id: "http",
        transport: "http" as const,
        method: name === "models.list" ? ("GET" as const) : command ? ("POST" as const) : ("QUERY" as const),
        path: `/llm/${name.replaceAll(".", "/")}`,
        input: name === "models.list" ? {} : { body: true as const },
        response: {
            successStatuses: [200],
            contentTypes: ["application/json"],
            errorStatuses: {
                INVALID_INPUT: 422,
                FORBIDDEN: 403,
                NOT_FOUND: 404,
                IDEMPOTENCY_CONFLICT: 409,
                CORE_UNAVAILABLE: 503,
            },
        },
    },
];
const models = define({
    id: "models.list",
    access: "admin",
    description:
        "List the operator-configured immutable model references and actual readiness. No upstream endpoint or credential is returned.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: z.strictObject({}),
    output: z.strictObject({ items: z.array(model).max(128) }),
    errors,
    bindings: bindings("models.list", false),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.llm.authorize(context),
    execute: ({ context, services }) => services.llm.models(context),
});
const create = define({
    id: "requests.create",
    access: "admin",
    description:
        "Queue one bounded structured inference request under the calling Provider owner. The request UUID is known before dispatch; poll requests.get and never invent missing token usage.",
    behavior: { effect: "command", execution: "sync", idempotency: "keyed", sensitive: true },
    input: z.strictObject({
        requestId: id,
        modelRef: text(193),
        prompt: text(128000),
        responseSchemaJson: text(32768),
        imageIds: z.array(id).max(4).optional(),
    }),
    output: job,
    errors,
    bindings: bindings("requests.create", true),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.llm.authorize(context),
    execute: ({ context, input, services }) => services.llm.create(context, input),
});
const get = define({
    id: "requests.get",
    access: "admin",
    description:
        "Read only an owned inference state/result without resubmitting to the model. Unknown upstream billing remains uncertain.",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    input: z.strictObject({ requestId: id }),
    output: job,
    errors,
    bindings: bindings("requests.get", false),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.llm.authorize(context),
    execute: ({ context, input, services }) => services.llm.get(context, input.requestId),
});
const upload = define({
    id: "media.upload",
    access: "admin",
    description:
        "Upload one immutable owner-private PNG input for inference. Supply your UUID before upload; bytes are bounded to 4 MiB and never become public files.",
    behavior: { effect: "command", execution: "sync", sensitive: true, idempotency: "none" },
    input: z.strictObject({ mediaId: id, bytes: contractBinary({ maxBytes: 4194304 }) }),
    output: z.strictObject({ id, digest: text(71), sizeBytes: z.int().min(1).max(4194304) }),
    errors,
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "PUT",
            path: "/llm/media/{mediaId}",
            input: { path: { mediaId: "mediaId" }, body: { binaryProperty: "bytes" } },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: {
                    INVALID_INPUT: 422,
                    FORBIDDEN: 403,
                    NOT_FOUND: 404,
                    IDEMPOTENCY_CONFLICT: 409,
                    CORE_UNAVAILABLE: 503,
                },
            },
        },
    ],
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.llm.authorize(context),
    execute: ({ context, input, services }) => services.llm.upload(context, input.mediaId),
});
const remove = define({
    id: "media.delete",
    access: "admin",
    description:
        "Delete an owned inference image and release its retained byte reservation. Unknown or foreign IDs reveal no bytes.",
    behavior: { effect: "command", execution: "sync", sensitive: true, idempotency: "keyed" },
    input: z.strictObject({ mediaId: id }),
    output: z.strictObject({ deleted: z.boolean() }),
    errors,
    bindings: bindings("media.delete", true),
    docs: ["overview.md"],
    authorize: ({ context, services }) => services.llm.authorize(context),
    execute: ({ context, input, services }) => services.llm.removeMedia(context, input.mediaId),
});
export const llmFeature = defineFeature({
    contractId: "ulvia/llm",
    version: "1.1.1",
    publisherId: "ulvia",
    name: "Language models",
    description:
        "Provider-owned inference through operator-selected model adapters, separate from agent orchestration and code execution.",
    catalogue: { icon: "brain", categories: ["infrastructure"] },
    documents: new URL("../../docs/", import.meta.url),
    capabilities: [models, create, get, upload, remove],
    mapError: (cause) => ({
        code: cause instanceof SystemJobError ? cause.code : "CORE_UNAVAILABLE",
        output: { message: "The inference request could not be completed." },
    }),
});
export type { LlmServices } from "../interfaces/Llm";
