import { defineCapability } from "files/capabilities/define";
import { boundedText } from "files/core/validation";
import { createWorkspaceUploadInputSchema, createWorkspaceUploadOutputSchema } from "files/schemas/workspace";
import { createWorkspaceUploadErrors as errors } from "files/schemas/errors";

export const createWorkspaceUpload = defineCapability({
    id: "workspace.upload.create",
    description: "Create an upload session in the server-managed site workspace.",
    access: "admin",
    behavior: { effect: "command", execution: "sync", idempotency: "none", sensitive: true },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "POST",
            path: "/workspace.upload.create",
            input: { body: true },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: {
                    INVALID_INPUT: 422,
                    NOT_FOUND: 404,
                    CORE_UNAVAILABLE: 503,
                    QUOTA_EXCEEDED: 409,
                },
            },
        },
    ],
    docs: ["overview.md", "site-files.md"],
    input: createWorkspaceUploadInputSchema,
    output: createWorkspaceUploadOutputSchema,
    errors,
    execute: ({ input, services }) =>
        services.workspace.createUpload({
            ...input,
            contentType: typeof input.contentType === "string" ? boundedText(input.contentType, 255) : undefined,
            imageProfile: input.imageProfile ?? undefined,
            fileId: typeof input.fileId === "string" ? boundedText(input.fileId, 128) : undefined,
        }),
});
