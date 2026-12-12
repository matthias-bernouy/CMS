import { httpTransportRequest } from "../route/bindings";
import { encodeHttpFieldParameter, encodeHttpParameter } from "@bernouy/ulvia-sources/language/bindings";
import type { CompiledHttpParameter, CompiledHttpBinding } from "@bernouy/ulvia-sources/language/bindings";
import type { CapabilityDefinition } from "@bernouy/ulvia-sources/language";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { UlviaScalarSchema } from "@bernouy/ulvia-sources/language/schema";
import type { GatewayTransportRequest } from "cms-gateway/invocation/interfaces/Invocation";

export interface PreparedHttpInvocation {
    readonly origin: string;
    readonly pathAndQuery: string;
    readonly method: string;
    /** Application headers only; credentials and identity are added by the trusted network adapter. */
    readonly headers: Readonly<Record<string, string>>;
    readonly body?: string | ReadableStream<Uint8Array>;
    readonly contentLength?: number;
}
export interface BoundHttpInvocation {
    readonly endpoint: string;
    readonly binding: CompiledHttpBinding;
    readonly capability: CapabilityDefinition;
    readonly input: Readonly<Record<string, unknown>>;
    readonly binaryBody?: Readonly<{
        stream: ReadableStream<Uint8Array>;
        contentType?: string;
        contentLength?: number;
    }>;
}

/** Compiles an admitted binding and validated input into one HTTP request. */
export function buildHttpInvocation(request: GatewayTransportRequest): PreparedHttpInvocation {
    return buildPreparedHttpInvocation(httpTransportRequest(request));
}

/** Internal transport path: the admitted binding has already been compiled. */
export function buildPreparedHttpInvocation(request: BoundHttpInvocation): PreparedHttpInvocation {
    const target = new URL(request.endpoint);
    if (
        target.username ||
        target.password ||
        target.search ||
        target.hash ||
        target.pathname !== "/" ||
        request.endpoint !== target.origin ||
        (target.protocol !== "https:" && target.protocol !== "http:")
    ) {
        throw new TypeError("provider endpoint must be a canonical HTTP origin");
    }
    const { binding, capability, input } = request;
    let path = binding.path;
    for (const parameter of binding.pathParameters) {
        const encoded = encode(parameter);
        if (encoded === undefined) {
            throw new TypeError(`missing required path property ${parameter.property}`);
        }
        path = path.replace(`{${parameter.wireName}}`, encoded);
    }
    const query = binding.query.flatMap((parameter) => {
        const encoded = encode(parameter);
        return encoded === undefined ? [] : [`${parameter.wireName}=${encoded}`];
    });
    const headers = Object.fromEntries(
        binding.headers.flatMap((parameter) => {
            const encoded = encode(parameter);
            return encoded === undefined ? [] : [[parameter.wireName, encoded]];
        }),
    );
    let body: string | ReadableStream<Uint8Array> | undefined;
    let contentLength: number | undefined;
    if (binding.body?.kind === "json") {
        const values: Record<string, unknown> = {};
        for (const property of binding.body.properties) {
            if (Object.hasOwn(input, property)) {
                values[property] = input[property];
            }
        }
        body = canonicalizeIJson(values);
        headers["content-type"] = "application/json";
    } else if (binding.body) {
        if (!request.binaryBody) {
            throw new TypeError("binary request body is missing");
        }
        body = request.binaryBody.stream;
        contentLength = request.binaryBody.contentLength;
        if (request.binaryBody.contentType) {
            headers["content-type"] = request.binaryBody.contentType;
        }
    }
    return Object.freeze({
        origin: target.origin,
        pathAndQuery: `${path}${query.length ? `?${query.join("&")}` : ""}`,
        method: binding.method,
        headers: Object.freeze(headers),
        ...(body === undefined ? {} : { body }),
        ...(contentLength === undefined ? {} : { contentLength }),
    });

    function encode(parameter: CompiledHttpParameter): string | undefined {
        const schema = capability.input.properties[parameter.property] as UlviaScalarSchema;
        return parameter.encoding === "http-field"
            ? encodeHttpFieldParameter(schema, input[parameter.property])
            : encodeHttpParameter(schema, input[parameter.property]);
    }
}
