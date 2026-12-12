import type { z } from "zod";
import type { editorCatalogueSchema } from "content/application/schemas/pages/outputs";
import type { ContentRepository } from "content/application/interfaces/ContentRepository";

export type CmsEditorBloc = CmsEditorCatalogue["items"][number];

export type CmsEditorCatalogue = z.output<typeof editorCatalogueSchema>;

export async function getCmsEditorCatalogue(
    repository: Pick<ContentRepository, "getBlocsList">,
    input: { parentBlocId?: string; slot?: string } = {},
): Promise<CmsEditorCatalogue> {
    const catalogue = await repository.getBlocsList(input.parentBlocId ? { includeHidden: true } : undefined);
    const target = input.parentBlocId
        ? catalogue.find(({ id }) => id === input.parentBlocId)?.slots?.[input.slot ?? ""]
        : undefined;
    const blocs = input.parentBlocId
        ? catalogue.filter(
              (bloc) =>
                  bloc.kind === "component" &&
                  target?.accepts?.some(
                      (accept) =>
                          (accept.kind === "component" && accept.tag === bloc.id) ||
                          (accept.kind === "any-component" && bloc.catalogue !== "hidden"),
                  ),
          )
        : catalogue;
    const items = blocs.map(
        (bloc): CmsEditorBloc => ({
            id: bloc.id,
            name: bloc.name,
            group: bloc.group,
            description: bloc.description,
            kind: bloc.kind,
            ownership: bloc.ownership.kind,
            order: bloc.catalogueOrder ?? 0,
            defaultContent: bloc.defaultContent ?? "",
            authoringJson: canonicalJson({
                slots: bloc.slots ?? {},
                ...(bloc.taxonomy ? { taxonomy: bloc.taxonomy } : {}),
                ...(bloc.categories ? { categories: bloc.categories } : {}),
                ...(bloc.initialDocument ? { initialDocument: bloc.initialDocument } : {}),
                settings: bloc.settings ?? [],
                ...(bloc.root ? { root: bloc.root } : {}),
            }),
        }),
    );
    items.sort(compareEditorBlocs);
    return { items };
}

function canonicalJson(value: unknown): string {
    return JSON.stringify(sortJson(value));
}

function sortJson(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(sortJson);
    }
    if (!value || typeof value !== "object") {
        return value;
    }
    return Object.fromEntries(
        Object.entries(value)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([key, item]) => [key, sortJson(item)]),
    );
}

function compareEditorBlocs(left: CmsEditorBloc, right: CmsEditorBloc): number {
    return (
        left.group.localeCompare(right.group) ||
        left.order - right.order ||
        left.name.localeCompare(right.name) ||
        left.id.localeCompare(right.id)
    );
}
