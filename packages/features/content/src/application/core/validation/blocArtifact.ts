import { parseHTML } from "linkedom";
import type { ContentRepository } from "content/application/interfaces/ContentRepository";
import { ContentValidationError } from "content/application/core/validation/errors";
import { expandCompositions, type CompositionDefinition } from "content/blocs/core/composition/expandCompositions";
import { validateStateQueryGraph } from "content/blocs/core/markup/bindings/operation/stateGraph";
import { validateBlocDocument } from "content/blocs/core/markup/validation/documents/blocDocument";
import {
    validatePageDocument,
    type PageDocumentBlocContract,
} from "content/blocs/core/markup/validation/documents/pageDocument";
import type { TBloc, TBlocWrite } from "content/blocs/interfaces/blocs";
import { validateBlocWrite } from "content/blocs/core/validation";
import { assertAcyclicBlocDependencies } from "content/blocs/core/markup/validation/documents/blocDependencyGraph";
import {
    resolveBindingAnalysisOptions,
    type ContentBindingValidationOptions,
} from "content/application/core/validation/bindingCapabilities";
import { validateSvgCapabilityReferences } from "content/application/core/validation/svgCapabilities";

type BlocCatalogueReader = Pick<ContentRepository, "getBlocsList">;

export async function validateBlocArtifact(
    repository: BlocCatalogueReader,
    value: TBlocWrite,
    bindingOptions: ContentBindingValidationOptions = {},
): Promise<TBloc> {
    const bloc = validateBlocWrite(value);
    const catalogueBlocs = (await repository.getBlocsList({ includeHidden: true })).filter(({ id }) => id !== bloc.id);
    const catalogue = catalogueBlocs.map(pageDocumentContract);
    const contract = pageDocumentContract(bloc);
    assertAcyclicBlocDependencies([...catalogueBlocs, bloc]);
    if (bloc.initialDocument) {
        const initial = validatePageDocument(bloc.initialDocument.html, [...catalogue, contract]);
        const { document } = parseHTML("<html><body></body></html>");
        document.body.innerHTML = initial.html;
        const roots = Array.from(document.body.childNodes).filter(
            (node) => node.nodeType === 1 || node.textContent?.trim(),
        );
        if (roots.length !== 1 || document.body.firstElementChild?.getAttribute("cms-bloc") !== bloc.id) {
            throw new ContentValidationError("initialDocument", "expected one matching Bloc root");
        }
        bloc.initialDocument = { html: initial.html };
    }
    const validated = validateBlocDocument(
        {
            ...contract,
            fixedContent: bloc.markupHTML,
            ...(bloc.defaultContent === undefined ? {} : { defaultContent: bloc.defaultContent }),
        },
        catalogue,
    );
    await validateSvgCapabilityReferences([validated.fixedContent, validated.defaultContent], bindingOptions);
    if (
        bindingOptions.resolveCapabilities ||
        bindingOptions.resolveQueryCapabilities ||
        bindingOptions.requireQueryCapabilityResolution
    ) {
        validateBlocDocument(
            {
                ...contract,
                ...(validated.fixedContent === undefined ? {} : { fixedContent: validated.fixedContent }),
                ...(validated.defaultContent === undefined ? {} : { defaultContent: validated.defaultContent }),
            },
            catalogue,
            [],
            await resolveBindingAnalysisOptions(validated.queries, validated.mutations, bindingOptions),
        );
    }
    const artifact: TBloc = {
        ...bloc,
        markupHTML: validated.fixedContent ?? bloc.markupHTML,
        ...(validated.defaultContent === undefined ? {} : { defaultContent: validated.defaultContent }),
    };
    validateComposedStateQueries([...catalogueBlocs, artifact], artifact);
    return artifact;
}

function validateComposedStateQueries(catalogue: readonly CompositionDefinition[], artifact: TBloc): void {
    const { document } = parseHTML("<!DOCTYPE html><html><body></body></html>");
    const rootTag = artifact.root.accepts[0] ?? "div";
    document.body.innerHTML = `<${rootTag} cms-bloc="${artifact.id}">${artifact.defaultContent ?? ""}</${rootTag}>`;
    try {
        expandCompositions(document.body, catalogue);
        validateStateQueryGraph(document.body);
    } catch (error) {
        throw new ContentValidationError(
            "bloc",
            error instanceof Error ? error.message : "invalid automatic state query graph",
        );
    }
}

function pageDocumentContract(
    bloc: Pick<TBloc, "id" | "kind" | "root" | "settings" | "slots" | "markupHTML">,
): PageDocumentBlocContract {
    return {
        id: bloc.id,
        kind: bloc.kind,
        markupHTML: bloc.markupHTML,
        slots: bloc.slots ?? {},
        root: bloc.root,
        ...(bloc.settings === undefined ? {} : { settings: bloc.settings }),
    };
}
