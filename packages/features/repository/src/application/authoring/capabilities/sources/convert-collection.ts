import { defineCapability } from "repository/application/authoring/capabilities/define";
import {
    collectionSourceConversionInputSchema,
    collectionSourceConversionOutputSchema,
} from "repository/application/authoring/schemas/sources/conversion";
import { authoringErrors } from "repository/application/authoring/schemas/errors";
import { convertCollectionSourcesToV2 } from "repository/repository/sources/conversion/blocDocuments";
import { AuthoringInputError } from "repository/application/authoring/core/input";
export const convertCollectionSources = defineCapability({
    id: "convert-collection-sources",
    description:
        "Convert an explicit v1 source snapshot into a v2 authoring draft without changing published releases or installing anything. Review diagnostics, choose a new version, then prepare the result.",
    access: "admin",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "QUERY",
            path: "/convert-collection-sources",
            input: { body: true },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: { INVALID_INPUT: 422, CORE_UNAVAILABLE: 503 },
            },
        },
    ],
    docs: ["collection-authoring.md"],
    input: collectionSourceConversionInputSchema,
    output: collectionSourceConversionOutputSchema,
    errors: authoringErrors,
    execute: ({ input }) => {
        const entries = input.classifications ?? [];
        if (new Set(entries.map(({ blocId }) => blocId)).size !== entries.length) {
            throw new AuthoringInputError("Duplicate classification mapping");
        }
        const mappings = Object.fromEntries(entries.map(({ blocId, ...mapping }) => [blocId, mapping]));
        try {
            return convertCollectionSourcesToV2(input.sourceJson, mappings);
        } catch {
            throw new AuthoringInputError("Invalid collection source snapshot");
        }
    },
});
