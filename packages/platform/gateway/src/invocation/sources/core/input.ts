import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
import { validateSchemaEnvelope } from "@bernouy/ulvia-sources/language/resolution";
import { canonicalizeIJson, parseStrictJson, deepFreeze } from "@bernouy/ulvia-sources/language/protocol";
import { MAX_GATEWAY_JSON_BYTES } from "cms-gateway/invocation/core/snapshotInvocation";
import type { SourceBinaryBody } from "./interfaces/invocation";
import { SourceGatewayError } from "../errors";

export function sourceInvocationInput(
    capability: CapabilityDefinition,
    value: { input: unknown; binaryBody?: SourceBinaryBody },
) {
    const binary = Object.entries(capability.input.properties).find(([, schema]) => schema.type === "binary");
    try {
        const input = deepFreeze(parseStrictJson(canonicalizeIJson(value.input, 64), MAX_GATEWAY_JSON_BYTES, 64));
        validateSchemaEnvelope(
            {
                ...capability.input,
                properties: Object.fromEntries(
                    Object.entries(capability.input.properties).filter(([, schema]) => schema.type !== "binary"),
                ),
                required: capability.input.required.filter((name) => name !== binary?.[0]),
            },
            input,
        );
        if (!binary && value.binaryBody) {
            throw new TypeError("Unexpected binary body");
        }
        if (binary && !value.binaryBody && capability.input.required.includes(binary[0])) {
            throw new TypeError("Missing binary body");
        }
        const maximum = binary?.[1].type === "binary" ? binary[1].maxBytes : MAX_GATEWAY_JSON_BYTES;
        if (
            value.binaryBody &&
            (!(value.binaryBody.stream instanceof ReadableStream) ||
                value.binaryBody.stream.locked ||
                (value.binaryBody.contentLength !== undefined &&
                    (!Number.isSafeInteger(value.binaryBody.contentLength) ||
                        value.binaryBody.contentLength < 0 ||
                        value.binaryBody.contentLength > maximum)))
        ) {
            throw new TypeError("Invalid binary length or stream");
        }
        return { input: input as Readonly<Record<string, unknown>>, bodyLimit: maximum };
    } catch (cause) {
        throw new SourceGatewayError("invalid_input", "Input violates the selected Source capability envelope", {
            cause,
        });
    }
}
