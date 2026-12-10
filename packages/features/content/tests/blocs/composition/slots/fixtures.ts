import type { ContentRepository, TBlocWrite } from "@bernouy/content";
import { InMemoryContentRepository, ValidatingContentRepository } from "@bernouy/content";

export const navTag = "fixture-nav-group";
export const shellTag = "fixture-sidebar-shell";
export const navItems = Array.from({ length: 4 }, () => `<div cms-bloc="${navTag}" slot="nav"></div>`).join("");

export function component(id: string, overrides: Partial<TBlocWrite> = {}): TBlocWrite {
    return {
        id,
        name: id,
        group: "Fixtures",
        description: "",
        kind: "component",
        root: { accepts: ["div"] },
        markupHTML: "<slot></slot>",
        viewJS: "",
        slots: {},
        ...overrides,
    };
}

export async function setup(raw: ContentRepository = new InMemoryContentRepository()) {
    const repository = new ValidatingContentRepository(raw);
    await repository.createBloc(component(navTag));
    await repository.createBloc(
        component(shellTag, {
            markupHTML: '<slot name="nav"></slot><slot name="content"></slot>',
            slots: {
                nav: { accepts: [{ kind: "component", tag: navTag }], min: 4, max: 4 },
                content: { accepts: [{ kind: "any-component" }], min: 0 },
            },
        }),
    );
    return { raw, repository };
}

export function shell(children: string): string {
    return `<div cms-bloc="${shellTag}">${children}</div>`;
}
