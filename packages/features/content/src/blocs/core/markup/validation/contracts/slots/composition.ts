import type { PageBlocContract } from "content/pages/interfaces/document";
import { createCompositionExpander } from "content/blocs/core/composition/expandCompositions";

/** Resolve only transparent compositions: retained component boundaries remain available for validation. */
export function compositionResolver(known: ReadonlyMap<string, PageBlocContract>) {
    const expand = createCompositionExpander(
        [...known.values()].flatMap((bloc) =>
            bloc.kind === "composition" && bloc.markupHTML !== undefined
                ? [{ id: bloc.id, kind: bloc.kind, markupHTML: bloc.markupHTML }]
                : [],
        ),
    );
    return (host: Element, beforeExpand: (host: Element) => void): Node[] => {
        const root = host.ownerDocument.createElement("div");
        root.append(host.cloneNode(true));
        expand(root, "render", new WeakMap(), beforeExpand);
        return Array.from(root.childNodes);
    };
}
