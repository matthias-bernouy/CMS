import type { ContentRepository } from "content/application/interfaces/ContentRepository";
import { PageRevisionConflictError, ContentValidationError } from "content/application/core/validation/errors";
import { CmsPageNotFoundError } from "./renamePage";
import { cmsPageId, cmsPageRevision, cmsPageIndexing } from "./pageDetails";

export async function updateCmsPageIndexing(
    repository: Pick<ContentRepository, "getPageById" | "updatePage">,
    input: { readonly id: string; readonly expectedRevision: number; readonly enabled: boolean },
) {
    const id = cmsPageId(input.id);
    const expectedRevision = cmsPageRevision(input.expectedRevision);
    if (typeof input.enabled !== "boolean") {
        throw new ContentValidationError("enabled", "Invalid Page indexing policy.", {
            code: "field.boolean",
            parameters: { field: "enabled" },
        });
    }
    const page = await repository.getPageById(id);
    if (!page) {
        throw new CmsPageNotFoundError(id);
    }
    if (page.revision !== expectedRevision) {
        throw new PageRevisionConflictError(expectedRevision, page.revision);
    }
    const indexing = { ...structuredClone(page.indexing), enabled: input.enabled };
    const updated = await repository.updatePage({ id, indexing }, expectedRevision);
    if (!updated) {
        throw new CmsPageNotFoundError(id);
    }
    return { id: updated.id, revision: updated.revision, indexing: cmsPageIndexing(updated) };
}
