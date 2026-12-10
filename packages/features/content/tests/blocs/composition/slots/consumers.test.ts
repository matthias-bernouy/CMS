import { expect, test } from "bun:test";
import { createCmsSiteBloc, publishCmsSiteBloc, readCmsSiteBloc, updateCmsSiteBloc } from "@bernouy/content";
import { parseHTML } from "linkedom";
import { expandCompositions } from "content/blocs/core/composition/expandCompositions";
import { editingRepositories } from "../../catalogue/editing/repositories";
import { component, navItems, navTag, setup, shell } from "./fixtures";

for (const [name, create] of editingRepositories) {
    test(`${name}: shared navigation publication rechecks every Page without rewriting Page documents`, async () => {
        const { raw, repository } = await setup(await create());
        const created = await createCmsSiteBloc(repository, {
            tag: "site-navigation",
            name: "Navigation",
            group: "Site",
            content: navItems.replaceAll(' slot="nav"', ""),
        });
        await publishCmsSiteBloc(repository, { tag: created.tag, revision: 1 });
        for (let index = 0; index < 8; index++) {
            await repository.insertPage(
                `/docs-${index}`,
                "Docs",
                shell('<div cms-bloc="site-navigation" slot="nav"></div>'),
            );
        }
        const pages = await raw.getAllPages();
        const read = await readCmsSiteBloc(repository, { tag: created.tag });
        const draft = JSON.parse(read.draftJson);
        draft.structure.push(structuredClone(draft.structure[0]));
        await updateCmsSiteBloc(repository, {
            tag: created.tag,
            definitionId: read.definitionId,
            revision: 1,
            draftJson: JSON.stringify(draft),
        });
        const before = await raw.getBlocRecord(created.tag);
        await expect(publishCmsSiteBloc(repository, { tag: created.tag, revision: 2 })).rejects.toMatchObject({
            diagnostics: [
                expect.objectContaining({ code: "slot.max", relatedResources: expect.arrayContaining([created.tag]) }),
            ],
        });
        expect(await raw.getBlocRecord(created.tag)).toEqual(before);
        expect(await raw.getAllPages()).toEqual(pages);
        draft.structure.pop();
        draft.structure[0].attributes.id = "updated-navigation";
        await updateCmsSiteBloc(repository, {
            tag: created.tag,
            definitionId: read.definitionId,
            revision: 2,
            draftJson: JSON.stringify(draft),
        });
        await publishCmsSiteBloc(repository, { tag: created.tag, revision: 3 });
        expect(await raw.getAllPages()).toEqual(pages);
        const definitions = await raw.getBlocsList({ includeHidden: true });
        const document = parseHTML("<html><body></body></html>").document;
        document.body.innerHTML = pages[0]!.content;
        expandCompositions(document.body, definitions);
        expect(document.body.querySelector(`[cms-bloc="${navTag}"]`)!.getAttribute("id")).toContain(
            "updated-navigation",
        );
    });

    test(`${name}: an unused published composition still blocks incompatible navigation changes`, async () => {
        const { raw, repository } = await setup(await create());
        const nav = await createCmsSiteBloc(repository, {
            tag: "site-menu",
            name: "Menu",
            group: "Site",
            content: navItems.replaceAll(' slot="nav"', ""),
        });
        await publishCmsSiteBloc(repository, { tag: nav.tag, revision: 1 });
        await repository.createBloc(
            component("fixture-layout", {
                kind: "composition",
                markupHTML: shell(`<div cms-bloc="${nav.tag}" slot="nav"></div>`),
            }),
        );
        const read = await readCmsSiteBloc(repository, { tag: nav.tag });
        const draft = JSON.parse(read.draftJson);
        draft.structure.pop();
        await updateCmsSiteBloc(repository, {
            tag: nav.tag,
            definitionId: read.definitionId,
            revision: 1,
            draftJson: JSON.stringify(draft),
        });
        const before = await raw.getBlocRecord(nav.tag);
        await expect(publishCmsSiteBloc(repository, { tag: nav.tag, revision: 2 })).rejects.toThrow(
            "requires at least 4",
        );
        expect(await raw.getBlocRecord(nav.tag)).toEqual(before);
    });
}
