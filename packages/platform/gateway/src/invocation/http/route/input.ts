import type { GatewayHttpRoute } from "./interfaces";
import { decodeHttpFieldParameter, decodeHttpParameter } from "@bernouy/ulvia-sources/language/bindings";
import type { CompiledHttpParameter } from "@bernouy/ulvia-sources/language/bindings";
import { GatewayError } from "cms-gateway/invocation/core/GatewayError";
import { readGatewayHttpInput } from "../readHttpInput";

export function requestIdempotencyKey(request: Request, route: GatewayHttpRoute): string | undefined {
    const explicit = parseIdempotencyKey(request.headers.get("idempotency-key"));
    if (explicit) {
        return explicit;
    }
    const behavior = route.capability.behavior;
    if (behavior.effect !== "command" || behavior.idempotency !== "keyed") {
        return undefined;
    }
    return parseIdempotencyKey(request.headers.get("x-ulvia-automatic-idempotency-key"));
}

export async function readBindingInput(
    request: Request,
    route: GatewayHttpRoute,
    signal?: AbortSignal,
): Promise<{
    input: Readonly<Record<string, unknown>>;
    binaryBody?: { stream: ReadableStream<Uint8Array>; contentType?: string; contentLength?: number };
}> {
    const input: Record<string, unknown> = {};
    for (const parameter of route.binding.pathParameters) {
        input[parameter.property] = decodeParameter(route, parameter, route.pathValues[parameter.wireName]);
    }
    const query = rawQueryParameters(new URL(request.url).search);
    for (const parameter of route.binding.query) {
        const values = query.get(parameter.wireName) ?? [];
        if (values.length > 1) {
            throw new GatewayError("invalid_input", "query parameter must not be repeated");
        }
        const value = decodeParameter(route, parameter, values[0]);
        if (value !== undefined) {
            input[parameter.property] = value;
        }
    }
    for (const parameter of route.binding.headers) {
        const value = decodeParameter(route, parameter, request.headers.get(parameter.wireName) ?? undefined);
        if (value !== undefined) {
            input[parameter.property] = value;
        }
    }
    if (route.binding.body?.kind === "json") {
        const bodyBinding = route.binding.body;
        const body = await readGatewayHttpInput(request, signal);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            throw new GatewayError("invalid_input", "JSON binding body must be an object");
        }
        const record = body as Record<string, unknown>;
        for (const name of bodyBinding.properties) {
            if (Object.hasOwn(record, name)) {
                input[name] = record[name];
            }
        }
        if (Object.keys(record).some((name) => !bodyBinding.properties.includes(name))) {
            throw new GatewayError("invalid_input", "JSON binding body contains an undeclared property");
        }
    }
    if (route.binding.body?.kind !== "binary") {
        return { input };
    }
    if (!request.body) {
        throw new GatewayError("invalid_input", "binary request body is required");
    }
    const lengthHeader = request.headers.get("content-length");
    const contentLength = lengthHeader === null ? undefined : Number(lengthHeader);
    if (
        lengthHeader !== null &&
        (!/^\d+$/u.test(lengthHeader) || !Number.isSafeInteger(contentLength) || contentLength! < 0)
    ) {
        throw new GatewayError("invalid_input", "content length is invalid");
    }
    const contentType = request.headers.get("content-type") ?? undefined;
    return {
        input,
        binaryBody: {
            stream: request.body,
            ...(contentType ? { contentType } : {}),
            ...(contentLength === undefined ? {} : { contentLength }),
        },
    };
}

function decodeParameter(
    route: GatewayHttpRoute,
    parameter: CompiledHttpParameter,
    encoded: string | undefined,
): unknown {
    try {
        const schema = route.capability.input.properties[parameter.property] as never;
        return parameter.encoding === "http-field"
            ? decodeHttpFieldParameter(schema, encoded)
            : decodeHttpParameter(schema, encoded);
    } catch {
        throw new GatewayError("invalid_input", `HTTP parameter ${parameter.property} is invalid`);
    }
}

function rawQueryParameters(search: string): ReadonlyMap<string, readonly string[]> {
    const result = new Map<string, string[]>();
    for (const field of search.slice(1).split("&")) {
        if (!field) {
            continue;
        }
        const separator = field.indexOf("=");
        const rawName = separator < 0 ? field : field.slice(0, separator);
        const rawValue = separator < 0 ? "" : field.slice(separator + 1);
        let name: string;
        try {
            name = decodeURIComponent(rawName.replace(/\+/g, "%20"));
        } catch {
            throw new GatewayError("invalid_input", "query parameter name is malformed");
        }
        const values = result.get(name) ?? [];
        values.push(rawValue);
        result.set(name, values);
    }
    return result;
}

function parseIdempotencyKey(value: string | null): string | undefined {
    if (value === null) {
        return undefined;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value)) {
        throw new GatewayError("invalid_input", "idempotency key is invalid");
    }
    return value;
}
