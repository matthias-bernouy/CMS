import type { ContentDiagnostic } from "content/application/interfaces/diagnostics";
import { ContentValidationError } from "content/application/core/validation/errors";

export function nodePath(node: Node): string {
    const indices: number[] = [];
    let current = node;
    while (current.parentNode && (current.parentNode as Element).localName !== "body") {
        indices.unshift(Array.from(current.parentNode.childNodes).indexOf(current as ChildNode));
        current = current.parentNode;
    }
    if (current.parentNode) {
        indices.unshift(Array.from(current.parentNode.childNodes).indexOf(current as ChildNode));
    }
    return `content/${indices.join("/")}`;
}

export function slotDiagnostic(
    code: string,
    message: string,
    blocId: string,
    path: string,
    resources: readonly string[] = [],
): ContentDiagnostic {
    return {
        code,
        severity: "error",
        message: message.slice(0, 2048),
        location: { blocId, path: path.slice(0, 2048), attribute: "slot" },
        relatedResources: [...new Set([blocId, ...resources])].filter((id) => id.length <= 200).slice(0, 8),
        suggestion:
            "Check the target slot, accepted Bloc types and effective item count, including composition outputs.",
    };
}

export function rejectSlot(field: string, diagnostic: ContentDiagnostic): never {
    throw new ContentValidationError(field, diagnostic.message, { code: diagnostic.code }, [diagnostic]);
}

export class SlotRefusal extends Error {
    constructor(readonly diagnostic: ContentDiagnostic) {
        super(diagnostic.message);
    }
}
