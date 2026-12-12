import type { SourceHttpExchange } from "./interfaces";
import { applicationHeaderName, snapshotHeaders } from "cms-gateway/protocol/http/headers";
import { parseSourceInvocationClaims } from "cms-gateway/protocol/source/claims";
import {
    snapshotRequestContext,
    encodeRequestContext,
    REQUEST_CONTEXT_HEADER,
} from "cms-gateway/protocol/http/requestContext";
import {
    encodeActorCredential,
    decodeActorCredential,
    ACTOR_CREDENTIAL_HEADER,
} from "cms-gateway/protocol/TrustedCapabilityEffects";

export function captureSourceExchange(value: SourceHttpExchange): SourceHttpExchange {
    const claims = parseSourceInvocationClaims(value.claims);
    if (
        typeof value.origin !== "string" ||
        !Number.isSafeInteger(value.bodyLimit) ||
        value.bodyLimit < 1 ||
        (typeof value.body === "string" && Buffer.byteLength(value.body) > value.bodyLimit) ||
        value.origin.length > 2048 ||
        typeof value.pathAndQuery !== "string" ||
        !["application/json", "*/*"].includes(value.accept) ||
        !(value.signal instanceof AbortSignal) ||
        (value.onDispatch !== undefined && typeof value.onDispatch !== "function") ||
        (value.authorizeDispatch !== undefined && typeof value.authorizeDispatch !== "function") ||
        !Array.isArray(value.boundHeaderNames) ||
        value.boundHeaderNames.length > 32 ||
        value.boundHeaderNames.some((name) => !applicationHeaderName(name)) ||
        typeof value.credentialRef !== "string" ||
        !/^\$\{[A-Z][A-Z0-9_]{0,127}\}$/u.test(value.credentialRef) ||
        !["GET", "HEAD", "QUERY", "POST", "PUT", "PATCH", "DELETE"].includes(value.method) ||
        (value.idempotencyKey !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value.idempotencyKey)) ||
        (value.contentLength !== undefined &&
            (!Number.isSafeInteger(value.contentLength) ||
                value.contentLength < 0 ||
                value.contentLength > value.bodyLimit)) ||
        (value.body !== undefined && typeof value.body !== "string" && !(value.body instanceof ReadableStream))
    ) {
        throw new TypeError("Invalid native Source HTTP exchange metadata");
    }
    const headers = snapshotHeaders(value.headers, new Set(["content-type", ...value.boundHeaderNames]));
    if (headers["content-type"] !== undefined && value.body === undefined) {
        throw new TypeError("Bodyless Source request cannot set Content-Type");
    }
    const actorCredential = value.actorCredential
        ? decodeActorCredential(encodeActorCredential(value.actorCredential))
        : undefined;
    if (
        actorCredential &&
        (claims.requested.sourceId !== "ulvia/cms.access" || !["resolve-actor", "logout"].includes(claims.capabilityId))
    ) {
        throw new TypeError("Actor credentials are restricted to Access");
    }
    return Object.freeze({
        ...value,
        origin: value.origin,
        pathAndQuery: value.pathAndQuery,
        method: value.method,
        claims,
        headers,
        boundHeaderNames: Object.freeze([...value.boundHeaderNames]),
        ...(value.requestContext ? { requestContext: snapshotRequestContext(value.requestContext) } : {}),
        ...(actorCredential ? { actorCredential: Object.freeze(actorCredential) } : {}),
    });
}
export function sourceHeaders(request: SourceHttpExchange, token: string): Readonly<Record<string, string>> {
    const context = request.requestContext;
    const forwarded = context
        ? Object.fromEntries(
              Object.entries(context.headers).filter(([name]) => !context.resource || name === "accept-language"),
          )
        : {};
    for (const [name, value] of Object.entries(forwarded)) {
        if (Object.hasOwn(request.headers, name) && request.headers[name] !== value) {
            throw new TypeError("Source context contradicts a bound header");
        }
    }
    const bound = new Set(request.boundHeaderNames);
    return Object.freeze({
        ...Object.fromEntries(Object.entries(forwarded).filter(([name]) => !bound.has(name))),
        ...request.headers,
        authorization: `Bearer ${token}`,
        "x-ulvia-request-id": request.claims.requestId,
        accept: request.accept,
        "accept-encoding": "identity",
        ...(context ? { [REQUEST_CONTEXT_HEADER]: encodeRequestContext(context) } : {}),
        ...(request.claims.trace ? { "x-ulvia-trace": JSON.stringify(request.claims.trace) } : {}),
        ...(request.idempotencyKey ? { "idempotency-key": request.idempotencyKey } : {}),
        ...(request.actorCredential
            ? { [ACTOR_CREDENTIAL_HEADER]: encodeActorCredential(request.actorCredential) }
            : {}),
        ...(request.contentLength === undefined ? {} : { "content-length": String(request.contentLength) }),
    });
}
