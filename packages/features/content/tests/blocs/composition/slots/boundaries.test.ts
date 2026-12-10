import { expect, test } from "bun:test";
import { validatePageDocument, validateBlocDocument } from "@bernouy/content/page-document";
import { ContentValidationError } from "@bernouy/content";
import { component, navTag, setup, shell } from "./fixtures";

test.each([0, 3, 5])("composition output count %s is checked together with adjacent children", async (count) => {
    const { repository } = await setup();
    await repository.createBloc(
        component("fixture-menu", {
            kind: "composition",
            markupHTML:
                Array.from({ length: count }, () => `<div cms-bloc="${navTag}"></div>`).join("") || "<slot></slot>",
        }),
    );
    const html = shell('<div cms-bloc="fixture-menu" slot="nav"></div>');
    await expect(repository.insertPage("/bad", "Bad", html)).rejects.toBeInstanceOf(ContentValidationError);
    expect(await repository.getPage("/bad")).toBeNull();
    if (count === 3) {
        await repository.insertPage(
            "/good",
            "Good",
            shell(`<div cms-bloc="${navTag}" slot="nav"></div><div cms-bloc="fixture-menu" slot="nav"></div>`),
        );
    }
});

test("nested multi-root composition outputs satisfy a typed slot without changing stored source", async () => {
    const { repository } = await setup();
    await repository.createBloc(
        component("fixture-pair", {
            kind: "composition",
            markupHTML: `<div cms-bloc="${navTag}"></div><div cms-bloc="${navTag}"></div>`,
        }),
    );
    await repository.createBloc(
        component("fixture-menu", {
            kind: "composition",
            markupHTML: '<div cms-bloc="fixture-pair"></div><div cms-bloc="fixture-pair"></div>',
        }),
    );
    const html = shell('<div cms-bloc="fixture-menu" slot="nav"></div>');
    await repository.insertPage("/nested", "Nested", html);
    expect((await repository.getPage("/nested"))!.content).toBe(html);
});

test("unavailable, recursive and mismatched composition outputs refuse with bounded diagnostics", async () => {
    const { repository } = await setup();
    const catalogue = await repository.getBlocsList();
    const make = (markupHTML: string) => ({
        id: "fixture-menu",
        kind: "composition" as const,
        root: { accepts: ["div" as const] },
        slots: {},
        markupHTML,
    });
    const html = shell('<div cms-bloc="fixture-menu" slot="nav"></div>');
    for (const [markup, code] of [
        [`<div cms-bloc="fixture-missing"></div>`, "slot.type"],
        ['<div cms-bloc="fixture-menu"></div>', "composition.budget"],
        ['<div cms-bloc="fixture-sidebar-shell"></div>', "slot.type"],
    ]) {
        try {
            validatePageDocument(html, [...catalogue, make(markup!)]);
            throw new Error("Expected invalid composition output");
        } catch (error) {
            expect(error).toBeInstanceOf(ContentValidationError);
            expect(error).toMatchObject({
                diagnostics: [
                    expect.objectContaining({ code, location: expect.objectContaining({ path: "content/0/0" }) }),
                ],
            });
        }
    }
});

test("forwarding checks types, aggregate bounds and fallback item counts", () => {
    const target = {
        id: "fixture-target",
        kind: "component" as const,
        root: { accepts: ["div" as const] },
        slots: { content: { accepts: [{ kind: "component" as const, tag: navTag }], min: 2, max: 3 } },
    };
    const nav = { id: navTag, kind: "component" as const, root: { accepts: ["div" as const] }, slots: {} };
    const owner = {
        id: "site-layout",
        kind: "composition" as const,
        root: { accepts: ["div" as const] },
        slots: { content: { accepts: [{ kind: "component" as const, tag: navTag }], min: 2, max: 3 } },
        fixedContent: '<div cms-bloc="fixture-target"><slot name="content" slot="content"></slot></div>',
    };
    expect(() => validateBlocDocument(owner, [target, nav])).not.toThrow();
    expect(() =>
        validateBlocDocument({ ...owner, slots: { content: { ...owner.slots.content, min: 4, max: 4 } } }, [
            target,
            nav,
        ]),
    ).toThrow("at most 3");
    expect(() =>
        validateBlocDocument(
            {
                ...owner,
                slots: { content: { accepts: [{ kind: "component", tag: "fixture-other" }], min: 2, max: 3 } },
            },
            [target, nav],
        ),
    ).toThrow("declared types");
    const fallback = owner.fixedContent.replace(
        "</slot>",
        `<div cms-bloc="${navTag}"></div><div cms-bloc="${navTag}"></div></slot>`,
    );
    // Omission uses two fallback items; every supplied value must still meet the minimum.
    expect(() =>
        validateBlocDocument(
            { ...owner, fixedContent: fallback, slots: { content: { ...owner.slots.content, min: 0 } } },
            [target, nav],
        ),
    ).not.toThrow();
    expect(() =>
        validateBlocDocument(
            { ...owner, fixedContent: fallback, slots: { content: { ...owner.slots.content, max: 0, min: 0 } } },
            [target, nav],
        ),
    ).not.toThrow();
});

test("composition work budgets are shared across all Page roots", () => {
    const composition = {
        id: "site-large",
        kind: "composition" as const,
        root: { accepts: ["div" as const] },
        slots: {},
        markupHTML: `<div>${"x".repeat(1_100_000)}</div>`,
    };
    const parent = {
        id: "fixture-prose",
        kind: "component" as const,
        root: { accepts: ["div" as const] },
        slots: { "": { accepts: [{ kind: "native-content" as const, profile: "prose" as const }] } },
    };
    const html = '<div cms-bloc="fixture-prose"><div cms-bloc="site-large"></div></div>'.repeat(4);
    expect(() => validatePageDocument(html, [composition, parent])).toThrow("character work budget");
});
