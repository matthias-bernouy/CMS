import { createTemplateIdScope, scopeTemplateIds, type TemplateIdScope } from "./scopeTemplateIds";

export const COMPOSITION_RUNTIME_ATTRIBUTE = "data-cms-composition";
export const COMPOSITION_INPUT_ATTRIBUTE = "data-cms-composition-input";
export const COMPOSITION_OUTPUT_ATTRIBUTE = "data-cms-composition-output";
export const COMPOSITION_CONTROLLER_ATTRIBUTE = "data-cms-composition-controller";
export const COMPOSITION_AUTHORED_ATTRIBUTE = "data-cms-composition-authored";
export const COMPOSITION_CONTROLLER_RUNTIME_ATTRIBUTE = "data-cms-composition-controller-runtime";
const COMPONENT_COMPOSITION_ATTRIBUTE = "data-cms-component-composition";

const SLOT_START = "cms-composition-slot-start:";
const SLOT_END = "cms-composition-slot-end:";
const FALLBACK_START = "cms-composition-slot-fallback-start:";
const FALLBACK_END = "cms-composition-slot-fallback-end:";
const COMPONENT_OUTPUT_START = "cms-component-output-start";
const COMPONENT_OUTPUT_END = "cms-component-output-end";

export type CompositionDefinition = {
    id: string;
    kind: "component" | "composition";
    markupHTML: string;
};
export type CompositionExpansionMode = "render" | "preview";
type ExpansionMarkup = { html: string; retainHost: boolean };

/**
 * Expands registered Bloc markup into real light DOM.
 *
 * Pure compositions replace their annotated root in rendered output. Component
 * markup keeps the native root carrying `cms-bloc`.
 * Preview mode retains page-owned children separately from generated markup.
 */
export function expandCompositions(
    root: ParentNode,
    definitions: readonly CompositionDefinition[],
    mode: CompositionExpansionMode = "render",
    origins?: WeakMap<Element, string>,
    beforeExpand?: (host: Element) => void,
): void {
    createCompositionExpander(definitions)(root, mode, origins, beforeExpand);
}

export function createCompositionExpander(definitions: readonly CompositionDefinition[]) {
    const markups = new Map<string, ExpansionMarkup>(
        definitions.map((definition) => [
            definition.id.toLowerCase(),
            { html: definition.markupHTML, retainHost: definition.kind === "component" },
        ]),
    );
    return (
        root: ParentNode,
        mode: CompositionExpansionMode = "render",
        origins?: WeakMap<Element, string>,
        beforeExpand?: (host: Element) => void,
    ): void => {
        if (markups.size === 0) {
            return;
        }

        const expanded = new WeakSet<Element>();
        const idScope = createTemplateIdScope(root);
        const budget = origins ? { remaining: 50_000, characters: 4 * 1024 * 1024 } : undefined;
        const expansionLimit = markups.size * 100 + 1_000;
        const pending: Element[] = [];
        pushElements(pending, Array.from(root.childNodes));
        let count = 0;
        while (pending.length) {
            const host = pending.pop()!;
            const id = host.getAttribute("cms-bloc")?.toLowerCase();
            if (!id || !markups.has(id) || expanded.has(host) || host.hasAttribute(COMPOSITION_RUNTIME_ATTRIBUTE)) {
                pushElements(pending, Array.from(host.childNodes));
                continue;
            }
            expanded.add(host);
            beforeExpand?.(host);
            const inserted = expandHost(
                host,
                markups.get(host.getAttribute("cms-bloc")!)!,
                mode,
                idScope,
                origins,
                budget,
            );
            if (++count === expansionLimit) {
                throw new Error(
                    "Composition expansion exceeded its safety limit; check for a recursive composition dependency",
                );
            }
            pushElements(pending, inserted);
        }
    };
}

/** Depth-first order preserves slot/ID behavior while visiting each inserted subtree once. */
function pushElements(pending: Element[], nodes: readonly Node[]): void {
    for (let index = nodes.length - 1; index >= 0; index--) {
        if (nodes[index]!.nodeType === 1) {
            pending.push(nodes[index] as Element);
        }
    }
}

function expandHost(
    host: Element,
    definition: ExpansionMarkup,
    mode: CompositionExpansionMode,
    idScope: TemplateIdScope,
    origins?: WeakMap<Element, string>,
    budget?: { remaining: number; characters: number },
): Node[] {
    const document = host.ownerDocument;
    const authored = Array.from(host.childNodes);
    const input = mode === "preview" ? document.createElement("template") : null;
    if (input) {
        input.setAttribute(COMPOSITION_INPUT_ATTRIBUTE, "");
        input.content.append(...authored.map((node) => node.cloneNode(true)));
    }
    const template = document.createElement("template");
    template.innerHTML = definition.html;
    scopeTemplateIds(template.content, idScope);
    if (origins) {
        for (const element of Array.from(template.content.querySelectorAll("*"))) {
            origins.set(element, host.getAttribute("cms-bloc")!);
        }
    }
    const forwarding = projectSlots(template.content, authored, mode, origins);
    if (budget) {
        budget.remaining -= template.content.querySelectorAll("*").length;
        budget.characters -= template.innerHTML.length;
        if (budget.remaining < 0 || budget.characters < 0) {
            throw new Error("Expanded document exceeds the authoring expansion work budget");
        }
    }
    if (input) {
        input.setAttribute("data-cms-composition-slot-forwarding", JSON.stringify(forwarding));
    }
    const controller = definition.retainHost ? null : copyHostAttributes(host, template.content);
    if (definition.retainHost) {
        if (input) {
            input.setAttribute(
                "data-cms-composition-host-attributes",
                JSON.stringify(Array.from(host.attributes).map((attribute) => [attribute.name, attribute.value])),
            );
        }
        applyRootMarker(host, template.content);
        if (mode === "render") {
            host.replaceChildren(...Array.from(template.content.childNodes));
            return Array.from(host.childNodes);
        }
        host.replaceChildren(
            input!,
            document.createComment(COMPONENT_OUTPUT_START),
            ...Array.from(template.content.childNodes),
            document.createComment(COMPONENT_OUTPUT_END),
        );
        host.setAttribute(COMPOSITION_RUNTIME_ATTRIBUTE, "");
        host.setAttribute(COMPONENT_COMPOSITION_ATTRIBUTE, "");
        return Array.from(host.childNodes);
    }

    if (mode === "render") {
        propagateHostSlot(host, template.content);
        const inserted = Array.from(template.content.childNodes);
        host.replaceWith(...inserted);
        return inserted;
    }

    const output = document.createElement("cms-composition-output");
    output.setAttribute(COMPOSITION_OUTPUT_ATTRIBUTE, "");
    controller?.setAttribute(COMPOSITION_CONTROLLER_RUNTIME_ATTRIBUTE, "");
    output.append(...Array.from(template.content.childNodes));
    host.replaceChildren(input!, output);
    host.setAttribute(COMPOSITION_RUNTIME_ATTRIBUTE, "");
    return Array.from(host.childNodes);
}

function applyRootMarker(host: Element, fragment: DocumentFragment): void {
    const marker = fragment.querySelector("template[cms-root]");
    if (!marker) {
        return;
    }
    for (const attribute of Array.from(marker.attributes)) {
        if (attribute.name !== "cms-root") {
            host.setAttribute(attribute.name, attribute.value);
        }
    }
    marker.remove();
}

function projectSlots(
    fragment: DocumentFragment,
    authored: Node[],
    mode: CompositionExpansionMode,
    origins?: WeakMap<Element, string>,
): Record<string, string | null> {
    const usedNames = new Set<string>();
    const forwarding: Record<string, string | null> = {};
    for (const slot of Array.from(fragment.querySelectorAll("slot"))) {
        const name = slot.getAttribute("name") ?? "";
        const forwardedSlot = slot.getAttribute("slot");
        const assigned = usedNames.has(name) ? [] : assignedNodes(authored, name);
        usedNames.add(name);
        if (!Object.hasOwn(forwarding, name)) {
            forwarding[name] = forwardedSlot;
        }
        const projected =
            assigned.length > 0
                ? assigned.map((node) => (mode === "preview" ? node : cloneWithOrigins(node, origins)))
                : Array.from(slot.childNodes);
        remapProjectedSlot(projected, name, forwardedSlot);
        if (mode === "preview") {
            const encodedName = encodeURIComponent(name);
            const start = slot.ownerDocument.createComment(`${SLOT_START}${encodedName}`);
            const end = slot.ownerDocument.createComment(`${SLOT_END}${encodedName}`);
            if (assigned.length > 0) {
                markAuthored(projected, name);
                slot.replaceWith(start, ...projected, end);
            } else {
                slot.replaceWith(
                    start,
                    end,
                    slot.ownerDocument.createComment(`${FALLBACK_START}${encodedName}`),
                    ...projected,
                    slot.ownerDocument.createComment(`${FALLBACK_END}${encodedName}`),
                );
            }
        } else {
            slot.replaceWith(...projected);
        }
    }
    return forwarding;
}

function cloneWithOrigins(node: Node, origins?: WeakMap<Element, string>): Node {
    const clone = node.cloneNode(true);
    if (origins && node.nodeType === 1) {
        const before = [node as Element, ...Array.from((node as Element).querySelectorAll("*"))];
        const after = [clone as Element, ...Array.from((clone as Element).querySelectorAll("*"))];
        for (const [index, element] of before.entries()) {
            const origin = origins.get(element);
            if (origin) {
                origins.set(after[index]!, origin);
            }
        }
    }
    return clone;
}

function markAuthored(nodes: Node[], slotName: string): void {
    for (const node of nodes) {
        if (node.nodeType === 1) {
            (node as Element).setAttribute(COMPOSITION_AUTHORED_ATTRIBUTE, slotName);
        }
    }
}

function assignedNodes(nodes: Node[], name: string): Node[] {
    return nodes.filter((node) => {
        if (node.nodeType !== 1) {
            return name === "";
        }
        const slot = (node as Element).getAttribute("slot") ?? "";
        return slot === name;
    });
}

function remapProjectedSlot(nodes: Node[], consumedSlot: string, forwardedSlot: string | null): void {
    for (const node of nodes) {
        if (node.nodeType !== 1) {
            continue;
        }
        const element = node as Element;
        if (consumedSlot) {
            const parts = new Set((element.getAttribute("part") ?? "").split(/\s+/u).filter(Boolean));
            parts.add(consumedSlot);
            element.setAttribute("part", [...parts].join(" "));
        }
        if (forwardedSlot === null) {
            element.removeAttribute("slot");
        } else {
            element.setAttribute("slot", forwardedSlot);
        }
    }
}

function copyHostAttributes(host: Element, fragment: DocumentFragment): Element | null {
    const controller = fragment.querySelector(`[${COMPOSITION_CONTROLLER_ATTRIBUTE}]`);
    if (!controller) {
        return null;
    }
    controller.removeAttribute(COMPOSITION_CONTROLLER_ATTRIBUTE);
    for (const attribute of Array.from(host.attributes)) {
        if (
            attribute.name !== "cms-bloc" &&
            attribute.name !== "slot" &&
            !attribute.name.startsWith("data-cms-composition")
        ) {
            controller.setAttribute(attribute.name, attribute.value);
        }
    }
    return controller;
}

function propagateHostSlot(host: Element, fragment: DocumentFragment): void {
    const slot = host.getAttribute("slot");
    if (slot === null) {
        return;
    }
    for (const node of Array.from(fragment.childNodes)) {
        if (node.nodeType === 1) {
            (node as Element).setAttribute("slot", slot);
        }
    }
}
