import { validateContentTextPlacements } from "content/pages/core/rendering/contentTextTraversal";
import { ContentValidationError } from "content/application/core/validation/errors";
import { extractRefs } from "content/blocs/core/markup/contentRefs";
import { managedNativeDocumentIssue } from "content/blocs/core/markup/validation/managedNativeElements";
import {
    extractQueries,
    extractMutations,
    validatePageContentDocument,
    type ContentQuery,
} from "content/blocs/core/markup/validation/nativeContent";
import { pageBlocHostAttributesIssue } from "content/blocs/core/markup/validation/contracts/hostAttributes";
import { createSlotValidator } from "content/blocs/core/markup/validation/contracts/slots";
import { rejectSlot } from "content/blocs/core/markup/validation/contracts/slots/diagnostics";
import type { PageBlocContract } from "content/pages/interfaces/document";
import {
    validateDocumentBindings,
    type BindingAnalysisOptions,
} from "content/blocs/core/markup/validation/bindingAnalysis";
import { parseHTML } from "linkedom";

export type PageDocumentBlocContract = PageBlocContract;

export type UnresolvedPageDocumentBloc = {
    readonly id: string;
};

export type PageDocumentValidationResult = {
    readonly html: string;
    readonly queries: readonly ContentQuery[];
    readonly mutations: readonly ContentQuery[];
    readonly uses: readonly string[];
};

/** Canonical document grammar shared by examples and site-owned Pages. */
export function validatePageDocument(
    html: string,
    blocs: readonly PageDocumentBlocContract[],
    options: {
        readonly unresolvedBlocs?: readonly UnresolvedPageDocumentBloc[];
        readonly hiddenBlocs?: readonly PageDocumentBlocContract[];
    } & BindingAnalysisOptions = {},
): PageDocumentValidationResult {
    const visible = new Map(blocs.map((bloc) => [bloc.id, bloc]));
    const hidden = new Map((options.hiddenBlocs ?? []).map((bloc) => [bloc.id, bloc]));
    const available = new Map([...visible, ...hidden]);
    const preflight = parseHTML("<!DOCTYPE html><html><head></head><body></body></html>").document;
    preflight.body.innerHTML = html;
    try {
        validateContentTextPlacements(preflight.body);
    } catch (error) {
        throw new ContentValidationError(
            "content",
            error instanceof Error ? error.message : "invalid server text placement",
        );
    }
    validateHosts(preflight, available, new Map((options.unresolvedBlocs ?? []).map((bloc) => [bloc.id, bloc])), true);
    const document = validatePageContentDocument(html);
    const normalized = document.body.innerHTML;
    const unresolved = new Map((options.unresolvedBlocs ?? []).map((bloc) => [bloc.id, bloc]));
    const uses = [...extractRefs(normalized).blocs].sort();
    const missing = uses.filter((tag) => !available.has(tag) && !unresolved.has(tag));
    if (missing.length > 0) {
        throw new ContentValidationError(
            "content",
            `unknown reference(s): ${missing.map((tag) => `bloc "${tag}"`).join(", ")}`,
            { code: "page.bloc_unknown", parameters: { bloc: missing.join(", ") } },
        );
    }

    const queries = extractQueries(document);
    const mutations = extractMutations(document);
    if (options.capabilities || options.requireCapabilityResolution) {
        validateDocumentBindings(document, options);
    }
    validateRoots(document, available, new Set(unresolved.keys()));
    validateHosts(document, available, unresolved);
    validateManagedNative(document.body, [...blocs, ...(options.hiddenBlocs ?? [])]);

    return { html: document.body.innerHTML, queries, mutations, uses };
}

function validateHosts(
    document: Document,
    known: ReadonlyMap<string, PageDocumentBlocContract>,
    unresolved: ReadonlyMap<string, UnresolvedPageDocumentBloc>,
    allowUnknown = false,
): void {
    for (const element of Array.from(document.body.querySelectorAll("*"))) {
        const tag = element.getAttribute("cms-bloc")?.toLowerCase();
        if (!tag || unresolved.has(tag)) {
            continue;
        }
        const bloc = known.get(tag);
        if (!bloc) {
            if (allowUnknown) {
                continue;
            }
            throw new ContentValidationError("content", `unknown reference: bloc "${tag}"`, {
                code: "page.bloc_unknown",
                parameters: { bloc: tag },
            });
        }
        const issue = pageBlocHostAttributesIssue(
            Object.fromEntries(element.getAttributeNames().map((name) => [name, element.getAttribute(name) ?? ""])),
            bloc,
            element.parentElement !== document.body,
            true,
            false,
            element.localName,
        );
        if (issue) {
            throw new ContentValidationError("content", issue);
        }
    }
}

function validateManagedNative(root: ParentNode, blocs: readonly PageDocumentBlocContract[]): void {
    const issue = managedNativeDocumentIssue(
        root,
        blocs.map((bloc) => ({ id: bloc.id, root: bloc.root })),
    );
    if (issue) {
        throw new ContentValidationError("content", issue);
    }
}

function validateRoots(
    document: Document,
    known: ReadonlyMap<string, PageDocumentBlocContract>,
    unresolved: ReadonlySet<string>,
): void {
    const validateSlots = createSlotValidator(known, unresolved);
    for (const node of Array.from(document.body.childNodes)) {
        if (node.nodeType !== 1) {
            continue;
        }
        const root = node as Element;
        const id = root.getAttribute("cms-bloc")?.toLowerCase();
        if (id && unresolved.has(id)) {
            continue;
        }
        const bloc = id ? known.get(id) : undefined;
        if (!id || !bloc) {
            throw new ContentValidationError(
                "content",
                `Page roots must declare an available cms-bloc identity; unknown roots are forbidden`,
            );
        }
        const issue = validateSlots(root, bloc);
        if (issue) {
            rejectSlot("content", issue);
        }
    }
}
