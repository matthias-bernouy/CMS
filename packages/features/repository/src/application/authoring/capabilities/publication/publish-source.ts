import { defineCapability } from "repository/application/authoring/capabilities/define";
import { publishInputSchema, publishSourceOutputSchema } from "repository/application/authoring/schemas/publication";
import { publicationErrors as errors } from "repository/application/authoring/schemas/errors";
import { requiredText } from "repository/application/authoring/core/input";
export const publishSource = defineCapability({
    id: "publish-source",
    description:
        "Publish the exact prepared Source digest and retain its private sources. This does not install or deploy it.",
    access: "admin",
    behavior: { effect: "command", execution: "sync", idempotency: "none", sensitive: true },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "POST",
            path: "/publish-source",
            input: { body: true },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: { INVALID_INPUT: 422, CORE_UNAVAILABLE: 503 },
            },
        },
    ],
    docs: ["overview.md", "artifact-authoring.md", "sources/source.md"],
    input: publishInputSchema,
    output: publishSourceOutputSchema,
    errors,
    execute: ({ services, input }) =>
        services.authoring.publishArtifact(
            "source",
            requiredText(input.preparationId),
            requiredText(input.expectedDigest),
        ),
});
