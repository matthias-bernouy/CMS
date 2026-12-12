import type { SourceAuthorizedInvocation } from "../interfaces/ports";
import { canonicalIJsonBytes } from "@bernouy/ulvia-sources/language/protocol";

/** Unknown stream lengths reserve the admitted upper bound; the Node writer enforces known lengths exactly. */
export function sourceDelegationInputBytes(
    context: SourceAuthorizedInvocation,
    input: Readonly<Record<string, unknown>>,
): number {
    const binary = Object.values(context.capability.input.properties).find((schema) => schema.type === "binary");
    const binaryBytes = context.invocation.binaryBody
        ? (context.invocation.binaryBody.contentLength ??
          (binary?.type === "binary" ? binary.maxBytes : Number.MAX_SAFE_INTEGER))
        : 0;
    return canonicalIJsonBytes(input, 64).byteLength + binaryBytes;
}
