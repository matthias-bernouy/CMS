import { defineCapability } from "content/application/capabilities/define";
import { pagesUpdateIndexingInputSchema } from "content/application/schemas/pages/inputs";
import { pageIndexingDetailsSchema } from "content/application/schemas/pages/outputs";
import { pagesUpdateSeoErrors as errors } from "content/application/schemas/errors";
import { updateCmsPageIndexing } from "content/pages/core/contracts/indexing";

export const pagesUpdateIndexing = defineCapability({
    id: "pages.update-indexing",
    description:
        "Enable or disable search engine indexing for the whole Page at its current revision. Disabled Pages remain published and accessible, emit noindex,follow, and are excluded from refreshed sitemaps. Preserve dynamic entity configuration.",
    access: "admin",
    behavior: { effect: "command", idempotency: "none", execution: "sync", sensitive: true },
    bindings: [
        {
            id: "http",
            transport: "http",
            method: "POST",
            path: "/pages/update-indexing",
            input: { body: true },
            response: {
                successStatuses: [200],
                contentTypes: ["application/json"],
                errorStatuses: { NOT_FOUND: 404, REVISION_CONFLICT: 409, INVALID_PAGE: 422, CORE_UNAVAILABLE: 503 },
            },
        },
        {
            id: "mcp",
            transport: "mcp",
            tool: {
                name: "content_pages_update_indexing",
                description:
                    "Enable or disable indexing for a Page using its current expectedRevision. This affects all languages and preserves publication and dynamic entity configuration.",
            },
        },
    ],
    docs: ["pages/indexing.md", "pages/revisions.md"],
    input: pagesUpdateIndexingInputSchema,
    output: pageIndexingDetailsSchema,
    errors,
    execute: ({ services, input }) => updateCmsPageIndexing(services.repo, input),
});
