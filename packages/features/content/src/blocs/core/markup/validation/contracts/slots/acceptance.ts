import type { PageBlocContract, PageSlotAccept } from "content/pages/interfaces/document";
type ContractBloc = PageBlocContract;
type ContractElement = Element & { readonly children: HTMLCollectionOf<ContractElement> };
const PHRASING = new Set(["a", "abbr", "b", "br", "cite", "code", "em", "small", "span", "strong"]);
const INLINE_ROOTS = new Set([...PHRASING, "figcaption", "h1", "h2", "h3", "h4", "h5", "h6", "label", "p"]);
const INLINE_DESCENDANTS = PHRASING;
const PROSE_ROOTS = new Set([...INLINE_ROOTS, "blockquote", "div", "ol", "p", "pre", "ul"]);
const PROSE_DESCENDANTS = new Set([...PROSE_ROOTS, "li"]);
export function nativeProfileAcceptsTag(
    accept: Extract<PageSlotAccept, { kind: "native-content" }>,
    tag: string,
): boolean {
    return (accept.profile === "phrasing" ? PHRASING : accept.profile === "inline" ? INLINE_ROOTS : PROSE_ROOTS).has(
        tag,
    );
}
export function acceptsCustomBloc(accept: PageSlotAccept, tag: string, bloc: ContractBloc | undefined): boolean {
    if (accept.kind === "any-component") {
        return bloc?.kind !== "composition";
    }
    if (accept.kind === "component") {
        return accept.tag === tag && bloc?.kind !== "composition";
    }
    return false;
}

export function acceptsNativeContent(
    accept: PageSlotAccept,
    element: ContractElement,
    allowTemplateSlots: boolean,
): boolean {
    const tag = element.localName.toLowerCase();
    if (accept.kind === "plain-text") {
        return tag === "span" && element.children.length === 0;
    }
    if (accept.kind !== "native-content") {
        return false;
    }
    const roots = accept.profile === "phrasing" ? PHRASING : accept.profile === "inline" ? INLINE_ROOTS : PROSE_ROOTS;
    const descendants = accept.profile === "prose" ? PROSE_DESCENDANTS : INLINE_DESCENDANTS;
    return roots.has(tag) && nativeSubtreeMatches(element, descendants, allowTemplateSlots);
}

export function acceptsText(accept: PageSlotAccept): boolean {
    return accept.kind === "plain-text" || accept.kind === "native-content";
}

function nativeSubtreeMatches(
    element: ContractElement,
    allowed: ReadonlySet<string>,
    allowTemplateSlots: boolean,
): boolean {
    for (const child of Array.from(element.children)) {
        if (
            (child.hasAttribute("slot") && !(allowTemplateSlots && child.localName === "slot")) ||
            (!allowed.has(child.localName.toLowerCase()) && !(allowTemplateSlots && child.localName === "slot")) ||
            !nativeSubtreeMatches(child, allowed, allowTemplateSlots)
        ) {
            return false;
        }
    }
    return true;
}
