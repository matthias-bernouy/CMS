import type { z } from "zod";
import type {
    pageDetailsSchema,
    pageEditingDetailsSchema,
    pageRouteDetailsSchema,
    pageSeoDetailsSchema,
} from "content/application/schemas/pages/outputs";
import { ContentValidationError } from "content/application/core/validation/errors";
import type { ContentRepository } from "content/application/interfaces/ContentRepository";
import type { TPage } from "content/pages/interfaces/pages";
import type { TSystem } from "content/settings/interfaces/settings";
import type { ContentDiagnostic } from "content/application/interfaces/diagnostics";
import { CmsPageNotFoundError } from "content/pages/core/contracts/renamePage";

export type CmsPageDetails = z.output<typeof pageDetailsSchema>;

export type CmsPageEditingDetails = z.output<typeof pageEditingDetailsSchema>;

export type CmsPageRouteDetails = z.output<typeof pageRouteDetailsSchema>;

export type CmsPageSeoDetails = z.output<typeof pageSeoDetailsSchema>;

export async function getCmsPage(
    repository: Pick<ContentRepository, "getPageById" | "getSystem">,
    input: { readonly id: string },
): Promise<CmsPageEditingDetails> {
    const id = cmsPageId(input.id);
    const [page, system] = await Promise.all([repository.getPageById(id), repository.getSystem()]);
    if (!page) {
        throw new CmsPageNotFoundError(id);
    }
    return cmsPageEditingDetails(page, system);
}

export function cmsPageId(value: unknown): string {
    if (typeof value !== "string" || value.length === 0 || value.length > 200) {
        throw new ContentValidationError("id", "Invalid Page id.");
    }
    return value;
}

export function cmsPageRevision(value: unknown): number {
    if (!Number.isSafeInteger(value) || (value as number) < 1) {
        throw new ContentValidationError("expectedRevision", "Invalid expected Page revision.");
    }
    return value as number;
}

export function cmsPageDetails(page: TPage, diagnostics?: readonly ContentDiagnostic[]): CmsPageDetails {
    return {
        id: page.id,
        revision: page.revision,
        path: page.path,
        title: page.title,
        description: page.description,
        content: page.content,
        tags: [...page.tags],
        visible: page.visible,
        ...(diagnostics ? { diagnostics } : {}),
    };
}

function cmsPageEditingDetails(page: TPage, system: TSystem): CmsPageEditingDetails {
    const languages = system.site.language ? [system.site.language, ...system.site.additionalLanguages] : [];
    return {
        ...cmsPageDetails(page),
        indexing: cmsPageIndexing(page),
        routes: languages.map((language) => ({
            language,
            path: page.paths?.[language] ?? (language === system.site.language ? page.path : ""),
            primary: language === system.site.language,
        })),
        seoEntries: languages.map((language) => ({
            language,
            title: page.seo?.[language]?.title ?? "",
            description: page.seo?.[language]?.description ?? "",
        })),
    };
}

export function cmsPageRouteDetails(page: TPage, system: TSystem): CmsPageRouteDetails {
    const details = cmsPageEditingDetails(page, system);
    return { id: details.id, revision: details.revision, path: details.path, routes: details.routes };
}

export function cmsPageSeoDetails(page: TPage, system: TSystem): CmsPageSeoDetails {
    const details = cmsPageEditingDetails(page, system);
    return { id: details.id, revision: details.revision, seoEntries: details.seoEntries };
}

/** Policy for the whole Page; a dynamic base URL may still be noindex. */
export function cmsPageIndexing(page: TPage) {
    return {
        enabled: page.indexing?.enabled !== false,
        configured: page.indexing !== undefined,
        dynamic: page.indexing?.entity !== undefined,
    };
}
