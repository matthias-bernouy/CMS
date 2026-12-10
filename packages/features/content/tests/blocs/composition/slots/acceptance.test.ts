import { expect, test } from "bun:test";
import { createCmsSiteBloc, publishCmsSiteBloc } from "@bernouy/content";
import { validatePageDocument } from "@bernouy/content/page-document";
import { expandCompositions } from "content/blocs/core/composition/expandCompositions";
import { parseHTML } from "linkedom";
import { navItems, navTag, setup, shell } from "./fixtures";

test("four direct Nav Groups and their published site composition satisfy the same typed slot", async () => {
    const { repository } = await setup();
    const created = await createCmsSiteBloc(repository, {
        tag: "site-primitives-nav",
        name: "Shared primitives navigation",
        group: "Documentation",
        content: navItems.replaceAll(' slot="nav"', ""),
    });
    await publishCmsSiteBloc(repository, { tag: created.tag, revision: 1 });
    await repository.insertPage("/direct", "Direct", shell(navItems));
    const content = shell(`<div cms-bloc="${created.tag}" slot="nav"></div>`);
    await repository.insertPage("/composed", "Composed", content);
    expect((await repository.getPage("/composed"))!.content).toBe(content);

    // Keep component hosts intact to check their public slots after only the composition expands.
    const catalogue = await repository.getBlocsList();
    const document = parseHTML("<html><body></body></html>").document;
    document.body.innerHTML = content;
    expandCompositions(
        document.body,
        catalogue.filter(({ kind }) => kind === "composition"),
    );
    expect(document.body.querySelectorAll(`[cms-bloc="${navTag}"][slot="nav"]`)).toHaveLength(4);
    expect(() => validatePageDocument(document.body.innerHTML, catalogue)).not.toThrow();
});

test.each([
    [5, navTag, /at most 4/],
    [3, navTag, /at least 4/],
    [4, "fixture-sidebar-shell", /does not accept Bloc/],
])("effective output still enforces count and type: %s %s", async (count, tag, message) => {
    const { repository } = await setup();
    const catalogue = await repository.getBlocsList();
    const children = Array.from({ length: count }, () => `<div cms-bloc="${tag}" slot="nav"></div>`).join("");
    expect(() => validatePageDocument(shell(children), catalogue)).toThrow(message);
});
