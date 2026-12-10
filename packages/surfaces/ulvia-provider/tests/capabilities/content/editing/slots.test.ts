import { expect, test } from "bun:test";
import { InMemoryContentRepository, ValidatingContentRepository } from "@bernouy/content";
import { contentTransport } from "../transport";

async function fixture() {
    const raw = new InMemoryContentRepository();
    const repo = new ValidatingContentRepository(raw);
    const component = (id: string) => ({
        id,
        name: id,
        group: "Fixtures",
        description: "",
        kind: "component" as const,
        root: { accepts: ["div" as const] },
        markupHTML: "<slot></slot>",
        viewJS: "",
        slots: {},
    });
    await repo.createBloc({ ...component("fixture-note"), catalogue: "hidden" });
    await repo.createBloc({
        ...component("fixture-slot-shell"),
        markupHTML: '<slot name="nav"></slot>',
        slots: { nav: { accepts: [{ kind: "component", tag: "fixture-note" }], min: 1, max: 1 } },
    });
    await repo.createBloc({
        ...component("fixture-generic"),
        markupHTML: '<slot name="content"></slot>',
        slots: { content: { accepts: [{ kind: "any-component" }] } },
    });
    return { raw, ...(await contentTransport({ repo })) };
}

test("signed HTTP contextual catalogue reveals explicit hidden choices only to the scoped administrator", async () => {
    const { call } = await fixture();
    const general = await (await call("pages.editor-catalogue", {})).json();
    expect(general.items.some((item: { id: string }) => item.id === "fixture-note")).toBe(false);
    const explicit = await (
        await call("pages.slot-catalogue", { parentBlocId: "fixture-slot-shell", slot: "nav" })
    ).json();
    expect(explicit.items.map((item: { id: string }) => item.id)).toEqual(["fixture-note"]);
    const generic = await (
        await call("pages.slot-catalogue", { parentBlocId: "fixture-generic", slot: "content" })
    ).json();
    expect(generic.items.some((item: { id: string }) => item.id === "fixture-note")).toBe(false);
    for (const claims of [{ instanceId: "foreign-instance" }, { actorKind: "user" as const }]) {
        const refused = await call(
            "pages.slot-catalogue",
            { parentBlocId: "fixture-slot-shell", slot: "nav" },
            { claims },
        );
        expect([401, 403]).toContain(refused.status);
        expect(await refused.text()).not.toContain('"items"');
    }
});

test("signed HTTP Page and site publication refusals retain slot paths and rules without writes", async () => {
    const { call, raw } = await fixture();
    const page = await call("pages.create", {
        path: "/bad",
        title: "Bad",
        content: '<div cms-bloc="fixture-slot-shell"></div>',
    });
    expect(page.status).toBe(422);
    expect((await page.json()).error).toMatchObject({
        code: "INVALID_PAGE",
        output: {
            diagnostics: [
                expect.objectContaining({
                    code: "slot.min",
                    location: { blocId: "fixture-slot-shell", path: "content/0", attribute: "slot" },
                }),
            ],
        },
    });
    expect(await raw.getPage("/bad")).toBeNull();
    const created = await call("site-blocs.create", {
        tag: "site-invalid",
        name: "Invalid",
        group: "Site",
        content: '<div cms-bloc="fixture-slot-shell"><div cms-bloc="fixture-generic" slot="nav"></div></div>',
    });
    expect(created.status).toBe(201);
    const before = await raw.getBlocRecord("site-invalid");
    const published = await call("site-blocs.publish", { tag: "site-invalid", revision: 1 });
    expect(published.status).toBe(422);
    expect((await published.json()).error).toMatchObject({
        code: "INVALID_SITE_BLOC",
        output: {
            diagnostics: [
                expect.objectContaining({
                    code: "slot.type",
                    location: expect.objectContaining({ path: "content/0/0" }),
                    relatedResources: expect.arrayContaining(["site-invalid"]),
                }),
            ],
        },
    });
    expect(await raw.getBlocRecord("site-invalid")).toEqual(before);
});
