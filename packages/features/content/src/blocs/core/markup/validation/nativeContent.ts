import { parseHTML } from "linkedom";
import { nativeDomTreeIssue } from "content/blocs/core/validation/nativeDom";
import { ContentValidationError } from "content/application/core/validation/errors";
import { hardenStoredHtml } from "content/blocs/core/markup/security/hardenStoredHtml";
import { storedMarkupSecurityIssue } from "content/blocs/core/markup/security/storedMarkupIssue";
import { parseMutation, parseQuery } from "content/blocs/core/markup/bindings";
import {
    assertBlocOperationBudget,
    assertBlocDomBudget,
    assertBlocMarkupLength,
} from "content/blocs/core/markup/validation/documents/blocBudgets";
import { validateNativeDocumentReferences } from "content/blocs/core/markup/validation/documents/nativeReferences";

export type BlocContentMarkupResult = {
    readonly html: string;
    readonly queries: readonly ContentQuery[];
    readonly mutations: readonly ContentMutation[];
};

export type ContentQuery = {
    readonly contractId: string;
    readonly capabilityId: string;
    readonly name: string;
};

export type ContentMutation = ContentQuery;

export function validatePageContentMarkup(value: string): string {
    return validatePageContentDocument(value).body.innerHTML;
}

/** Keep the checked DOM private to one validation instead of serializing and parsing it again. */
export function validatePageContentDocument(value: string): Document {
    const document = validateNativeDocument(value, "content");
    for (const node of Array.from(document.body.childNodes)) {
        if (node.nodeType === 3 && node.textContent?.trim()) {
            throw new ContentValidationError("content", "Page root text must be owned by a Bloc slot", {
                code: "page.root_text",
            });
        }
        if (node.nodeType === 1 && !(node as Element).hasAttribute("cms-bloc")) {
            throw new ContentValidationError(
                "content",
                `native <${(node as Element).localName}> cannot be a Page root without cms-bloc`,
                { code: "page.root_bloc", parameters: { tag: (node as Element).localName } },
            );
        }
    }
    return document;
}

export function validateSiteBlocDefaultContent(value: string, ownerTag?: string): string {
    const html = validateNativeMarkup(value, "draft.defaultContent", ownerTag, {}, true);
    const { document } = parseHTML("<!DOCTYPE html><html><head></head><body></body></html>");
    document.body.innerHTML = html;
    for (const node of Array.from(document.body.childNodes)) {
        if (node.nodeType === 3 && node.textContent?.trim()) {
            throw new ContentValidationError(
                "draft.defaultContent",
                "Site Bloc default text must be owned by a referenced Bloc",
            );
        }
        if (node.nodeType === 1 && !(node as Element).hasAttribute("cms-bloc")) {
            throw new ContentValidationError(
                "draft.defaultContent",
                `native <${(node as Element).localName}> must be a direct referenced Bloc child`,
            );
        }
    }
    return html;
}

/** Canonical fixed/default Bloc-document grammar shared by every Bloc producer. */
export function validateBlocContentMarkup(
    value: string,
    options: {
        readonly field: string;
        readonly kind: "default" | "fixed";
        readonly ownerTag?: string;
        readonly parentTag?: string;
    },
): BlocContentMarkupResult {
    const html = validateNativeMarkup(
        value,
        options.field,
        options.kind === "default" ? options.ownerTag : options.parentTag,
        {
            allowIncompleteMedia: options.kind === "default",
            rootIsComponentChild: options.kind === "default",
            allowTextAttributes: true,
            ...(options.kind === "fixed"
                ? {
                      allowImplementationAttributes: true,
                      allowTemplateSlots: true,
                      rootIsComponentChild: true,
                      skipRootPlacement: true,
                  }
                : {}),
        },
        true,
    );
    const { document } = parseHTML("<!DOCTYPE html><html><head></head><body></body></html>");
    document.body.innerHTML = html;
    const queries = extractQueries(document);
    const mutations = extractMutations(document);
    assertBlocOperationBudget(options.field, queries.length + mutations.length);
    return { html, queries, mutations };
}

export function extractQueries(document: Document): readonly ContentQuery[] {
    const bindings = Array.from(document.querySelectorAll("[cms-query]"), (element) =>
        parseQuery(element.getAttribute("cms-query") ?? ""),
    ).filter((query): query is NonNullable<typeof query> => query !== null);
    const names = new Set<string>();
    for (const query of bindings) {
        if (names.has(query.name)) {
            throw new ContentValidationError("content", `CMS query name ${JSON.stringify(query.name)} must be unique`);
        }
        names.add(query.name);
    }
    const queries = bindings.filter((query): query is ContentQuery => "contractId" in query);
    return queries;
}

export function extractMutations(document: Document): readonly ContentMutation[] {
    const bindings = Array.from(document.querySelectorAll("form[cms-mutation]"), (element) =>
        parseMutation(element.getAttribute("cms-mutation") ?? ""),
    ).filter((mutation): mutation is NonNullable<typeof mutation> => mutation !== null);
    return bindings.filter((mutation) => !mutation.contractId.startsWith("edge."));
}

function validateNativeMarkup(
    value: string,
    field: string,
    rootParentTag?: string,
    options: Parameters<typeof nativeDomTreeIssue>[1] = {},
    enforceBlocBudgets = false,
): string {
    return validateNativeDocument(value, field, rootParentTag, options, enforceBlocBudgets).body.innerHTML;
}

function validateNativeDocument(
    value: string,
    field: string,
    rootParentTag?: string,
    options: Parameters<typeof nativeDomTreeIssue>[1] = {},
    enforceBlocBudgets = false,
): Document {
    if (enforceBlocBudgets) {
        assertBlocMarkupLength(field, value);
    }
    const securityIssue = storedMarkupSecurityIssue(value);
    if (securityIssue) {
        throw htmlRefusal(field, securityIssue);
    }
    const hardened = hardenStoredHtml(value);
    const { document } = parseHTML("<!DOCTYPE html><html><head></head><body></body></html>");
    document.body.innerHTML = hardened;
    if (enforceBlocBudgets) {
        assertBlocDomBudget(field, document.body);
    }
    if (containsComment(document.body)) {
        throw new ContentValidationError(field, "HTML comments are not part of the persisted Page grammar", {
            code: "page.html_comments",
        });
    }
    const issue = nativeDomTreeIssue(document.body, { ...options, rootParentTag });
    if (issue) {
        throw htmlRefusal(field, issue);
    }
    validateNativeDocumentReferences(document, field);
    return document;
}

function containsComment(root: Node): boolean {
    for (const child of Array.from(root.childNodes)) {
        if (child.nodeType === 8 || containsComment(child)) {
            return true;
        }
    }
    return false;
}

/** Keep actionable grammar details in the existing bounded public diagnostic channel. */
function htmlRefusal(field: string, message: string): ContentValidationError {
    return new ContentValidationError(field, message, { code: "page.html_invalid", parameters: { field } }, [
        {
            code: "page.html_invalid",
            severity: "error",
            message: message.slice(0, 2048),
            location: { path: field.slice(0, 2048) },
            suggestion: "Correct this grammar violation before submitting the Page again.",
        },
    ]);
}
