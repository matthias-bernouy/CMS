import { defineCapability } from "content/application/capabilities/define";
import {
    presentationGetInputSchema,
    presentationGetOutputSchema,
} from "content/application/schemas/examples/presentations";
import { lookupErrors, exampleErrors } from "content/application/schemas/errors";
import { ContentCapabilityError } from "content/application/core/capabilities/errors";
export const presentationGet = defineCapability({
    id: "presentations.get",
    description:
        "Read the authored presentation of one Bloc from an installed collection, with its exact release identity.",
    access: "admin",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "QUERY",
            path: "/presentations/get",
            input: { body: true },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: { INVALID_INPUT: 422, NOT_FOUND: 404, CORE_UNAVAILABLE: 503 },
            },
        },
    ],
    docs: ["overview.md"],
    input: presentationGetInputSchema,
    output: presentationGetOutputSchema,
    errors: { ...lookupErrors, ...exampleErrors },
    execute: ({ services, input }) => {
        if (!services.contributions.getPresentation) {
            throw new ContentCapabilityError("CORE_UNAVAILABLE");
        }
        return services.contributions.getPresentation(input);
    },
});
