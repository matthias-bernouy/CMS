import type { PageSlot, PageSlotAccept } from "content/pages/interfaces/document";
import { nativeProfileAcceptsTag } from "./acceptance";

/** Templates admit a possible common input; concrete Pages check the effective values exactly. */
export function forwardsInto(source: PageSlot, target: PageSlot): boolean {
    return (source.accepts ?? []).some((accept) =>
        (target.accepts ?? []).some((candidate) => overlaps(candidate, accept)),
    );
}

function overlaps(target: PageSlotAccept, source: PageSlotAccept): boolean {
    if (target.kind === "any-component") {
        return source.kind === "component" || source.kind === "any-component";
    }
    if (source.kind === "any-component") {
        return target.kind === "component";
    }
    if (target.kind === "component" && source.kind === "component") {
        return target.tag === source.tag;
    }
    if (target.kind === "native-content") {
        if (source.kind === "plain-text") {
            return true;
        }
        return (
            source.kind === "native-content" ||
            (source.kind === "native-element" && source.accepts.some((tag) => nativeProfileAcceptsTag(target, tag)))
        );
    }
    if (source.kind === "native-content") {
        return overlaps(source, target);
    }
    if (target.kind === "native-element" && source.kind === "native-element") {
        return (
            source.accepts.some((tag) => target.accepts.includes(tag)) &&
            Object.entries(source.attributes ?? {}).every(([name, constraint]) => {
                const other = target.attributes?.[name];
                return (
                    !other ||
                    !(constraint.required || other.required) ||
                    !constraint.values ||
                    !other.values ||
                    constraint.values.some((value) => other.values!.includes(value))
                );
            })
        );
    }
    if (target.kind === "plain-text" && source.kind === "native-element") {
        return source.accepts.includes("span");
    }
    if (source.kind === "plain-text" && target.kind === "native-element") {
        return target.accepts.includes("span");
    }
    return target.kind === "plain-text" && source.kind === "plain-text";
}
