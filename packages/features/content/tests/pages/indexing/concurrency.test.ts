import { expect, spyOn, test } from "bun:test";
import { InMemoryContentRepository, ValidatingContentRepository } from "@bernouy/content";
import { updateCmsPageIndexing } from "content/pages/core/contracts/indexing";
import { PRODUCT_PAGE } from "../../seo/indexing/fixtures";

test("a guessed future revision cannot overwrite entity configuration written after the Page read", async () => {
    const repository = new ValidatingContentRepository(new InMemoryContentRepository());
    await repository.insertPage("/page", "Page");
    const page = (await repository.getPage("/page"))!;
    const get = repository.getPageById.bind(repository);
    const currentEntity = structuredClone(PRODUCT_PAGE.indexing.entity);
    currentEntity.label = "New entity configuration";
    const read = spyOn(repository, "getPageById").mockImplementationOnce(async (id) => {
        const old = await get(id);
        await repository.updatePage({ id, indexing: { enabled: true, entity: currentEntity } }, 1);
        return old;
    });
    await expect(
        updateCmsPageIndexing(repository, { id: page.id, expectedRevision: 2, enabled: false }),
    ).rejects.toMatchObject({ expectedRevision: 2, actualRevision: 1 });
    read.mockRestore();
    expect(await repository.getPageById(page.id)).toMatchObject({
        revision: 2,
        indexing: { enabled: true, entity: currentEntity },
    });
});

test("a Page deleted after reading cannot be recreated by its indexing update", async () => {
    const repository = new ValidatingContentRepository(new InMemoryContentRepository());
    await repository.insertPage("/page", "Page");
    const page = (await repository.getPage("/page"))!;
    const write = spyOn(repository, "updatePage").mockImplementationOnce(async () => {
        await repository.deletePage(page.id, 1);
        return null;
    });
    await expect(
        updateCmsPageIndexing(repository, { id: page.id, expectedRevision: 1, enabled: false }),
    ).rejects.toThrow("not found");
    expect(await repository.getPageById(page.id)).toBeNull();
    write.mockRestore();
});
