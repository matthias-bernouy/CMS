import {
    compileHttpBinding,
    encodeHttpFieldParameter,
    encodeHttpParameter,
} from "@bernouy/ulvia-sources/language/bindings";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
import type { CompiledHttpParameter } from "@bernouy/ulvia-sources/language/bindings";
import type { UlviaScalarSchema } from "@bernouy/ulvia-sources/language/schema";
import type { CallOptions, CapabilitySummary } from "../interfaces/client";

/** Definitions shape requests only; the server revalidates input and authority. */
export function capabilityRequest(
    description: CapabilitySummary,
    input: Readonly<Record<string, unknown>>,
    options: CallOptions,
): { path: string; init: RequestInit; binary: boolean } {
    if (!description.definitionJson) {
        throw new TypeError("Describe the capability before preparing a request");
    }
    const capability = parseStrictJson(description.definitionJson, 1024 * 1024, 64) as CapabilityDefinition;
    if (capability.id !== description.id || !/^[a-z][a-z0-9.-]*\/[a-z][a-z0-9.-]*$/u.test(description.contractId)) {
        throw new TypeError("Capability identity is invalid");
    }
    const binding = compileHttpBinding(capability);
    const binary = binding.body?.kind === "binary" ? binding.body.property : undefined;
    const mapped = new Set([
        ...binding.pathParameters.map(({ property }) => property),
        ...binding.query.map(({ property }) => property),
        ...binding.headers.map(({ property }) => property),
        ...(binding.body?.kind === "json" ? binding.body.properties : []),
    ]);
    if (Object.keys(input).some((key) => !mapped.has(key))) {
        throw new TypeError("Capability input contains an unmapped property");
    }
    if (
        capability.behavior.effect === "command" &&
        capability.behavior.idempotency === "keyed" &&
        !options.idempotencyKey
    ) {
        throw new TypeError("This command requires an explicit idempotency key");
    }
    const headers = new Headers();
    if (options.idempotencyKey) {
        if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(options.idempotencyKey)) {
            throw new TypeError("Invalid idempotency key");
        }
        headers.set("idempotency-key", options.idempotencyKey);
    }
    let path = binding.path;
    for (const parameter of binding.pathParameters) {
        const value = encode(parameter);
        if (value === undefined || [".", ".."].includes(decodeURIComponent(value))) {
            throw new TypeError("A required path parameter is invalid");
        }
        path = path.replace(`{${parameter.wireName}}`, value);
    }
    const query = binding.query.flatMap((parameter) => {
        const value = encode(parameter);
        return value === undefined ? [] : [`${encodeURIComponent(parameter.wireName)}=${value}`];
    });
    for (const parameter of binding.headers) {
        if (
            /^(authorization|cookie|host|connection|content-length|proxy-.*|sec-.*|x-ulvia-.*)$/iu.test(
                parameter.wireName,
            )
        ) {
            throw new TypeError("Capability binding uses a reserved client header");
        }
        const value = encode(parameter);
        if (value !== undefined) {
            headers.set(parameter.wireName, value);
        }
    }
    let body: BodyInit | undefined;
    if (binding.body?.kind === "json") {
        body = canonicalizeIJson(
            Object.fromEntries(
                binding.body.properties.filter((key) => Object.hasOwn(input, key)).map((key) => [key, input[key]]),
            ),
        );
        if (new TextEncoder().encode(body).byteLength > 2 * 1024 * 1024) {
            throw new TypeError("Capability input is too large");
        }
        headers.set("content-type", "application/json");
    } else if (binary) {
        if (!options.binary) {
            throw new TypeError("This capability requires a binary Blob");
        }
        body = options.binary;
        headers.set("content-type", options.binary.type || "application/octet-stream");
    }
    return {
        path: `/.cms/call/${description.contractId}${path}${query.length ? `?${query.join("&")}` : ""}`,
        init: { method: binding.method, headers, body, signal: options.signal },
        binary: capability.output.type === "binary",
    };
    function encode(parameter: CompiledHttpParameter): string | undefined {
        const schema = capability.input.properties[parameter.property] as UlviaScalarSchema;
        return parameter.encoding === "http-field"
            ? encodeHttpFieldParameter(schema, input[parameter.property])
            : encodeHttpParameter(schema, input[parameter.property]);
    }
}
