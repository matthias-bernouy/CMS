import type { PageBlocContract, PageSlot } from "content/pages/interfaces/document";
import { managedNativeElementContractIssue } from "content/blocs/core/markup/validation/managedNativeElements";
import { acceptsCustomBloc, acceptsNativeContent, acceptsText } from "./acceptance";
import { forwardsInto } from "./forwarding";
import type { SlotValidation } from "./validation";
type ElementHost = Element & { readonly children: HTMLCollectionOf<ElementHost> };
export type Count = { min: number; max: number };
export function slotItem(
    context: SlotValidation,
    node: Node,
    slot: PageSlot,
    parent: PageBlocContract,
    path: string,
    depth: number,
    name: string,
): Count {
    context.consume(parent, path, depth);
    const fail = (message: string) =>
        context.refuse("slot.type", `<${parent.id}> slot ${JSON.stringify(name)} ${message}`, parent, path);
    if (node.nodeType === 3) {
        if (!context.nativeOwned && !(slot.accepts ?? []).some(acceptsText)) {
            fail("does not accept text");
        }
        return { min: 1, max: 1 };
    }
    const child = node as ElementHost;
    if (context.templates && child.localName === "slot") {
        const source = context.owner?.slots?.[child.getAttribute("name") ?? ""];
        if (!source || ((source.min ?? 0) > 0 && !forwardsInto(source, slot))) {
            context.refuse(
                "slot.forwarding",
                `<${parent.id}> slot ${JSON.stringify(name)} cannot accept the declared types of forwarded slot ${JSON.stringify(child.getAttribute("name") ?? "")}`,
                parent,
                path,
                context.owner ? [context.owner.id] : [],
            );
        }
        const fallback = { min: 0, max: 0 };
        for (const node of Array.from(child.childNodes)) {
            if (node.nodeType !== 1 && !(node.nodeType === 3 && node.textContent?.trim())) {
                continue;
            }
            const count = context.item(node, slot, parent, path, depth + 1, name);
            fallback.min += count.min;
            fallback.max += count.max;
        }
        const placeholders = Array.from((child.getRootNode() as ParentNode).querySelectorAll("slot"));
        const first = placeholders.find(
            (placeholder) => (placeholder.getAttribute("name") ?? "") === (child.getAttribute("name") ?? ""),
        );
        if (first !== child || source.max === 0 || !forwardsInto(source, slot)) {
            return fallback;
        }
        return {
            min: source.min ? source.min : Math.min(1, fallback.min),
            max: Math.max(source.max ?? Infinity, fallback.max),
        };
    }
    const tag = child.getAttribute("cms-bloc")?.toLowerCase();
    if (tag) {
        const nested = context.known.get(tag);
        if (!nested && !context.unresolved.has(tag)) {
            fail(`references unavailable Bloc <${tag}>`);
        }
        if (nested?.kind === "composition") {
            const total = { min: 0, max: 0 };
            for (const output of context.output(child, nested, path, depth)) {
                if (output.nodeType !== 1 && !(output.nodeType === 3 && output.textContent?.trim())) {
                    continue;
                }
                const count = context.item(output, slot, parent, path, depth + 1, name);
                total.min += count.min;
                total.max += count.max;
            }
            return total;
        }
        if (!(slot.accepts ?? []).some((accept) => acceptsCustomBloc(accept, tag, nested))) {
            fail(`does not accept Bloc ${tag}`);
        }
        if (nested) {
            context.check(child, nested, path, depth + 1);
        }
    } else if (!context.nativeOwned) {
        const accepts = slot.accepts ?? [];
        const managed = accepts.filter(
            (accept) => accept.kind === "native-element" && accept.accepts.includes(child.localName as never),
        );
        if (managed.length) {
            const issues = managed.map((accept) =>
                accept.kind === "native-element" ? managedNativeElementContractIssue(child, accept) : null,
            );
            if (!issues.some((issue) => issue === null)) {
                fail(issues[0]!);
            }
        } else if (!accepts.some((accept) => acceptsNativeContent(accept, child, context.templates))) {
            fail(`does not accept native <${child.localName}>`);
        }
    }
    return { min: 1, max: 1 };
}
