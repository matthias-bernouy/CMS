import { defineCapability } from "repository/application/authoring/capabilities/define";
import { prepareInputSchema, prepareSourceOutputSchema } from "repository/application/authoring/schemas/preparations";
import { authoringErrors as errors } from "repository/application/authoring/schemas/errors";
import { prepareCandidate } from "repository/application/authoring/core/preparation";
import { requiredText } from "repository/application/authoring/core/input";
export const prepareSource = defineCapability({
    id: "prepare-source",
    description: "Validate and prepare Source files without publication or installation.",
    access: "admin",
    behavior: { effect: "command", execution: "sync", idempotency: "none", sensitive: true },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "POST",
            path: "/prepare-source",
            input: { body: true },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: { INVALID_INPUT: 422, CORE_UNAVAILABLE: 503 },
            },
        },
    ],
    docs: ["overview.md", "artifact-authoring.md", "sources/source.md"],
    input: prepareInputSchema,
    output: prepareSourceOutputSchema,
    errors,
    execute: ({ services, input }) => prepareCandidate(services.authoring, "source", requiredText(input.sourceJson)),
});
