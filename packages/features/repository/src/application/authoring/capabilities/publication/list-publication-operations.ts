import { authorizePublication } from "../../core/authority";
import { defineCapability } from "../define";
import { listPublicationOperationsInputSchema, listPublicationOperationsOutputSchema } from "../../schemas/operations";
import { publicationErrors as errors } from "../../schemas/errors";

export const listPublicationOperations = defineCapability({
    id: "list-publication-operations",
    description:
        "Find the current author's durable collection publications in this instance, including failed operations. Follow nextCursor and use each item's exact references with get-publication-operation.",
    access: "admin",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "QUERY",
            path: "/publication-operations",
            input: { body: true },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: { INVALID_INPUT: 422, CORE_UNAVAILABLE: 503, FORBIDDEN: 403 },
            },
        },
        {
            id: "mcp",
            transport: "mcp",
            tool: {
                name: "authoring_list_publication_operations",
                description:
                    "Find your collection publication operations, including failures, with references for get-publication-operation. This list is scoped to the current author and instance.",
            },
        },
    ],
    docs: ["overview.md", "collection-authoring.md"],
    input: listPublicationOperationsInputSchema,
    output: listPublicationOperationsOutputSchema,
    errors: { ...errors, FORBIDDEN: errors.INVALID_INPUT },
    authorize: authorizePublication,
    execute: async ({ services, input, context }) => {
        if (!services.authoringOperations) {
            throw new Error("Authoring operation queries are unavailable");
        }
        return listPublicationOperationsOutputSchema.parse(
            await services.authoringOperations.list(context.siteId, input, context),
        );
    },
});
