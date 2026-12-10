import { expect, test } from "bun:test";
import { publishCmsSiteBloc, readCmsSiteBloc, updateCmsSiteBloc } from "@bernouy/content";
import { siteBlocDefinition, siteBlocSnapshot } from "../../siteBlocFixture";
import { navTag, setup, shellTag } from "./fixtures";
import { validatePageDocument, validateBlocDocument } from "@bernouy/content/page-document";

for (const named of [false, true]) {
    test(`site Shell with ${named ? "named" : "default"} content placeholder: publication and Page insertion`, async () => {
        const { raw, repository } = await setup();
        const definition = siteBlocDefinition();
        await repository.createSiteBloc(definition);
        const draft = siteBlocSnapshot({
            structure: [
                {
                    kind: "bloc",
                    tag: shellTag,
                    attributes: {},
                    children: [
                        ...Array.from({ length: 4 }, () => ({
                            kind: "bloc" as const,
                            tag: navTag,
                            attributes: { slot: "nav" },
                            children: [],
                        })),
                        { kind: "slot", slotId: "body" },
                    ],
                },
            ],
            slots: [
                {
                    id: "body",
                    label: "Page content",
                    ...(named ? { slot: "content" } : {}),
                    accepts: [{ kind: "any-component" }],
                },
            ],
            defaultContent: "",
        });
        await updateCmsSiteBloc(repository, {
            tag: definition.tag,
            definitionId: definition.id,
            revision: 1,
            draftJson: JSON.stringify(draft),
        });
        const before = await raw.getBlocRecord(definition.tag);
        if (!named) {
            await expect(publishCmsSiteBloc(repository, { tag: definition.tag, revision: 2 })).rejects.toThrow(
                'Invalid fixedContent: <fixture-sidebar-shell> direct parent does not declare slot target "(default)"',
            );
            expect(await raw.getBlocRecord(definition.tag)).toEqual(before);
            return;
        }
        await publishCmsSiteBloc(repository, { tag: definition.tag, revision: 2 });
        const read = await readCmsSiteBloc(repository, { tag: definition.tag });
        expect(JSON.parse(read.publishedJson!).slots).toEqual(draft.slots);
        // Publication retains both the assembly and its public slot contract.
        const artifact = (await raw.getBlocRecord(definition.tag))!.artifact!;
        expect(artifact.markupHTML).toContain('<slot name="content" slot="content"></slot>');
        expect(artifact.slots).toEqual({ content: { accepts: [{ kind: "any-component" }] } });
        await repository.insertPage(
            "/shell",
            "Shell",
            `<div cms-bloc="${definition.tag}"><div cms-bloc="${navTag}" slot="content"></div></div>`,
        );
        expect(await raw.getPage("/shell")).not.toBeNull();
    });
}

test("publication retains default insertion content and the default slot cardinality", async () => {
    const { raw, repository } = await setup();
    const draft = siteBlocSnapshot({
        structure: [{ kind: "slot", slotId: "body" }],
        slots: [{ id: "body", label: "Body", accepts: [{ kind: "component", tag: navTag }], min: 1, max: 2 }],
        defaultContent: `<div cms-bloc="${navTag}"></div>`,
    });
    const definition = siteBlocDefinition({ draft });
    await repository.createSiteBloc(definition);
    await publishCmsSiteBloc(repository, { tag: definition.tag, revision: 1 });
    const artifact = (await raw.getBlocRecord(definition.tag))!.artifact!;
    expect(artifact.defaultContent).toBe(draft.defaultContent);
    expect(artifact.slots).toEqual({ "": { accepts: [{ kind: "component", tag: navTag }], min: 1, max: 2 } });
    await expect(
        repository.insertPage("/missing-default", "Missing", `<div cms-bloc="${definition.tag}"></div>`),
    ).rejects.toThrow("at least 1");
    await repository.insertPage(
        "/with-default",
        "Default",
        `<div cms-bloc="${definition.tag}">${artifact.defaultContent}</div>`,
    );
});

test("broad forwarding declarations still enforce concrete counts and component types at a Page root", () => {
    const nav = { id: navTag, kind: "component" as const, root: { accepts: ["div" as const] }, slots: {} };
    const other = { ...nav, id: "fixture-other" };
    const target = {
        ...nav,
        id: "fixture-target",
        slots: { content: { accepts: [{ kind: "component" as const, tag: navTag }], min: 2, max: 3 } },
    };
    const wrapper = {
        ...nav,
        id: "site-wrapper",
        kind: "composition" as const,
        slots: { content: { accepts: [{ kind: "any-component" as const }], min: 0, max: 4 } },
        markupHTML: '<div cms-bloc="fixture-target"><slot name="content" slot="content"></slot></div>',
    };
    expect(() =>
        validateBlocDocument({ ...wrapper, fixedContent: wrapper.markupHTML }, [nav, other, target]),
    ).not.toThrow();
    const html = (count: number, tag = navTag) =>
        `<div cms-bloc="site-wrapper">${Array.from({ length: count }, () => `<div cms-bloc="${tag}" slot="content"></div>`).join("")}</div>`;
    expect(() => validatePageDocument(html(2), [nav, other, target, wrapper])).not.toThrow();
    expect(() => validatePageDocument(html(1), [nav, other, target, wrapper])).toThrow("at least 2");
    expect(() => validatePageDocument(html(4), [nav, other, target, wrapper])).toThrow("at most 3");
    expect(() => validatePageDocument(html(2, other.id), [nav, other, target, wrapper])).toThrow(
        "does not accept Bloc",
    );
});

test("composition projection cannot exempt authored managed-native inputs from their own contract", () => {
    const wrapper = {
        id: "site-wrapper",
        kind: "composition" as const,
        root: { accepts: ["div" as const] },
        slots: { content: { accepts: [{ kind: "any-component" as const }] } },
        markupHTML: '<slot name="content"></slot>',
    };
    const checkbox = {
        id: "fixture-checkbox",
        kind: "component" as const,
        root: { accepts: ["div" as const] },
        slots: {
            "": {
                accepts: [
                    {
                        kind: "native-element" as const,
                        accepts: ["input" as const],
                        attributes: { type: { required: true, values: ["checkbox"] } },
                    },
                ],
                min: 1,
                max: 1,
            },
        },
    };
    const html = (type: string) =>
        `<div cms-bloc="site-wrapper"><div cms-bloc="fixture-checkbox" slot="content"><input type="${type}"></div></div>`;
    expect(() => validatePageDocument(html("checkbox"), [wrapper, checkbox])).not.toThrow();
    expect(() => validatePageDocument(html("text"), [wrapper, checkbox])).toThrow(
        'native attribute "type" must be one of "checkbox"',
    );
});
