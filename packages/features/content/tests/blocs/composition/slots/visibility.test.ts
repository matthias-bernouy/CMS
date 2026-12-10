import { expect, test } from "bun:test";
import { getCmsEditorCatalogue } from "content/pages/core/contracts/editorCatalogue";
import { editingRepositories } from "../../catalogue/editing/repositories";
import { component, navItems, navTag, setup, shell } from "./fixtures";

for (const [name, create] of editingRepositories) {
    test(`${name}: hiding keeps Page bytes and placements valid while discovery stays contextual`, async () => {
        const { raw, repository } = await setup(await create());
        await repository.createBloc(
            component("fixture-generic", { slots: { content: { accepts: [{ kind: "any-component" }] } } }),
        );
        const documents = [
            `<div cms-bloc="${navTag}"></div>`,
            shell(navItems),
            `<div cms-bloc="fixture-generic"><div cms-bloc="${navTag}" slot="content"></div></div>`,
        ];
        for (const [index, document] of documents.entries()) {
            await repository.insertPage(`/visibility-${index}`, "Visibility", document);
        }
        const before = await raw.getAllPages();
        await repository.replaceBloc(component(navTag, { catalogue: "hidden" }));
        expect((await getCmsEditorCatalogue(repository)).items.some(({ id }) => id === navTag)).toBe(false);
        expect(
            (await getCmsEditorCatalogue(repository, { parentBlocId: "fixture-sidebar-shell", slot: "nav" })).items.map(
                ({ id }) => id,
            ),
        ).toEqual([navTag]);
        expect(
            (await getCmsEditorCatalogue(repository, { parentBlocId: "fixture-generic", slot: "content" })).items.some(
                ({ id }) => id === navTag,
            ),
        ).toBe(false);
        expect(await raw.getAllPages()).toEqual(before);
        for (const page of before) {
            const published = await repository.updatePage({ id: page.id, visible: true }, page.revision);
            expect(published?.content).toBe(page.content);
        }
        expect(await raw.getBlocRecord(navTag)).not.toBeNull();
    });
}
