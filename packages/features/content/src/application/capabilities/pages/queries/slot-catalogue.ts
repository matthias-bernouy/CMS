import { defineCapability } from "content/application/capabilities/define";
import { slotCatalogueInputSchema } from "content/application/schemas/pages/inputs";
import { editorCatalogueSchema } from "content/application/schemas/pages/outputs";
import { serviceErrors as errors } from "content/application/schemas/errors";
import { getCmsEditorCatalogue } from "content/pages/core/contracts/editorCatalogue";
export const pagesSlotCatalogue = defineCapability({
    id: "pages.slot-catalogue",
    description:
        "List contextual insertion choices for one parent Bloc slot, including explicitly accepted hidden components.",
    access: "admin",
    behavior: { effect: "query", execution: "sync", sensitive: true },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "GET",
            path: "/pages/slot-catalogue",
            input: { query: { parentBlocId: "parentBlocId", slot: "slot" } },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: { CORE_UNAVAILABLE: 503 },
            },
        },
    ],
    docs: ["overview.md", "pages/create-and-publish.md", "pages/verify.md", "pages/revisions.md", "pages/design.md"],
    input: slotCatalogueInputSchema,
    output: editorCatalogueSchema,
    errors,
    execute: ({ services, input }) => getCmsEditorCatalogue(services.repo, input),
});
