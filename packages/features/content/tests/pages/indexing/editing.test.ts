import { expect, spyOn, test } from "bun:test";
import { InMemoryContentRepository, ValidatingContentRepository } from "@bernouy/content";
import { updateCmsPageIndexing } from "content/pages/core/contracts/indexing";
import { getCmsPage } from "content/pages/core/contracts/pageDetails";
import { createMongoContentRepository } from "../../application/mongo/contentMongoFixture";
import { PRODUCT_PAGE } from "../../seo/indexing/fixtures";

for (const kind of ["memory", "mongo"] as const) {
    test(`${kind}: indexing preserves Page content, publication, languages and dynamic entity configuration`, async () => {
        const inner = kind === "memory" ? new InMemoryContentRepository() : createMongoContentRepository().repository;
        if ("init" in inner) {
            await inner.init();
        }
        const repository = new ValidatingContentRepository(inner);
        await repository.insertPage("/product", "Product", "");
        const page = (await repository.getPage("/product"))!;
        expect((await getCmsPage(repository, { id: page.id })).indexing).toEqual({
            enabled: true,
            configured: false,
            dynamic: false,
        });
        expect((await repository.getPageById(page.id))!.indexing).toBeUndefined();
        const saved = (await repository.updatePage(
            {
                id: page.id,
                indexing: structuredClone(PRODUCT_PAGE.indexing),
                visible: true,
                seo: { fr: { title: "Produit" } },
            },
            1,
        ))!;
        const before = structuredClone((await repository.getPageById(page.id))!);
        const reads = spyOn(repository, "getPageById");
        const writes = spyOn(repository, "updatePage");
        const disabled = await updateCmsPageIndexing(repository, {
            id: page.id,
            expectedRevision: saved.revision,
            enabled: false,
        });
        expect(disabled).toEqual({
            id: page.id,
            revision: saved.revision + 1,
            indexing: { enabled: false, configured: true, dynamic: true },
        });
        expect(reads).toHaveBeenCalledTimes(1);
        expect(writes).toHaveBeenCalledTimes(1);
        expect(await repository.getPageById(page.id)).toEqual({
            ...before,
            revision: before.revision + 1,
            indexing: { ...before.indexing, enabled: false },
        });
        reads.mockRestore();
        writes.mockRestore();
        const enabled = await updateCmsPageIndexing(repository, {
            id: page.id,
            expectedRevision: disabled.revision,
            enabled: true,
        });
        expect(enabled.indexing.enabled).toBe(true);
        expect((await repository.getPageById(page.id))!.indexing!.entity).toEqual(before.indexing!.entity);
    });

    test(`${kind}: stale revisions, invalid values, unknown Pages and concurrent writes never overwrite unrelated state`, async () => {
        const inner = kind === "memory" ? new InMemoryContentRepository() : createMongoContentRepository().repository;
        if ("init" in inner) {
            await inner.init();
        }
        const repository = new ValidatingContentRepository(inner);
        await repository.insertPage("/page", "Page");
        const page = (await repository.getPage("/page"))!;
        const read = spyOn(repository, "getPageById");
        for (const enabled of [null, "false", 0, {}, []]) {
            await expect(
                updateCmsPageIndexing(repository, { id: page.id, expectedRevision: 1, enabled: enabled as boolean }),
            ).rejects.toThrow();
        }
        for (const expectedRevision of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
            await expect(
                updateCmsPageIndexing(repository, { id: page.id, expectedRevision, enabled: false }),
            ).rejects.toThrow();
        }
        expect(read).not.toHaveBeenCalled();
        read.mockRestore();
        await expect(
            updateCmsPageIndexing(repository, { id: "missing", expectedRevision: 1, enabled: false }),
        ).rejects.toThrow("not found");
        const outcomes = await Promise.allSettled([
            updateCmsPageIndexing(repository, { id: page.id, expectedRevision: 1, enabled: false }),
            updateCmsPageIndexing(repository, { id: page.id, expectedRevision: 1, enabled: true }),
        ]);
        expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
        const saved = (await repository.getPageById(page.id))!;
        expect(saved.revision).toBe(2);
        await expect(
            updateCmsPageIndexing(repository, { id: page.id, expectedRevision: 1, enabled: false }),
        ).rejects.toMatchObject({ expectedRevision: 1, actualRevision: 2 });
        expect(await repository.getPageById(page.id)).toEqual(saved);
    });
}
