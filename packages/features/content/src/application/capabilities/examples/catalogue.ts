import { defineCapability } from "content/application/capabilities/define";
import {
    blocCatalogueInputSchema,
    blocCatalogueOutputSchema,
} from "content/application/schemas/examples/presentations";
import { lookupErrors, exampleErrors } from "content/application/schemas/errors";
import { ContentCapabilityError } from "content/application/core/capabilities/errors";
export const blocCatalogue = defineCapability({
    id: "blocs.catalogue",
    description: "Browse listed Blocs of one installed collection with stable taxonomy keys and localized labels.",
    access: "admin",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "QUERY",
            path: "/blocs/catalogue",
            input: { body: true },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: { INVALID_INPUT: 422, NOT_FOUND: 404, CORE_UNAVAILABLE: 503 },
            },
        },
    ],
    docs: ["overview.md"],
    input: blocCatalogueInputSchema,
    output: blocCatalogueOutputSchema,
    errors: { ...lookupErrors, ...exampleErrors },
    execute: ({ services, input }) => {
        if (!services.contributions.blocCatalogue) {
            throw new ContentCapabilityError("CORE_UNAVAILABLE");
        }
        return services.contributions.blocCatalogue(input);
    },
});
