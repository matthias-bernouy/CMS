import type { ResolvedSource } from "@bernouy/ulvia-sources";
import type { PreparedSourceClientCall } from "./prepare";
import type { ActiveSourceReturnConnection } from "./connections/interfaces";
import type { PreparedHttpInvocation } from "cms-gateway/invocation/http/transport/buildHttpInvocation";
import { buildPreparedHttpInvocation } from "cms-gateway/invocation/http/transport/buildHttpInvocation";
import { snapshotHeaders, applicationHeaderName } from "cms-gateway/protocol/http/headers";
import { encodeRequestContext, REQUEST_CONTEXT_HEADER } from "cms-gateway/protocol/http/requestContext";
import { CMS_CAPABILITY_CALL_ROUTE } from "cms-gateway/invocation/http/routes";

export function sourceClientWire(
    target: ResolvedSource,
    call: PreparedSourceClientCall,
    connection: ActiveSourceReturnConnection,
): PreparedHttpInvocation {
    if (call.binding.headers.some(({ wireName }) => !applicationHeaderName(wireName))) {
        throw new TypeError("Native Source bindings cannot write reserved Gateway headers");
    }
    const prepared = buildPreparedHttpInvocation({ ...call, endpoint: connection.gatewayOrigin });
    const path = `${CMS_CAPABILITY_CALL_ROUTE}/${target.release.sourceId}${prepared.pathAndQuery}`;
    const url = new URL(path, connection.gatewayOrigin);
    if (
        url.origin !== connection.gatewayOrigin ||
        url.hash ||
        `${url.pathname}${url.search}` !== path ||
        url.pathname.length > 16_384
    ) {
        throw new TypeError("Native Source binding escaped its exact Gateway path");
    }
    const headers = snapshotHeaders(
        prepared.headers,
        new Set(["content-type", ...call.binding.headers.map(({ wireName }) => wireName)]),
    );
    const context = call.requestContext;
    const forwarded = context
        ? Object.fromEntries(
              Object.entries(context.headers).filter(([name]) => !context.resource || name === "accept-language"),
          )
        : {};
    for (const [name, value] of Object.entries(forwarded)) {
        if (Object.hasOwn(headers, name) && headers[name] !== value) {
            throw new TypeError("Native Source client context contradicts a bound header");
        }
    }
    return Object.freeze({
        ...prepared,
        pathAndQuery: path,
        headers: Object.freeze({
            ...forwarded,
            ...headers,
            authorization: `Bearer ${connection.token}`,
            accept:
                call.binding.response.kind === "operation-handle" || call.capability.output.type !== "binary"
                    ? "application/json"
                    : "*/*",
            "accept-encoding": "identity",
            "x-ulvia-source-version": target.release.version,
            "x-ulvia-source-digest": target.digest,
            ...(context ? { [REQUEST_CONTEXT_HEADER]: encodeRequestContext(context) } : {}),
            ...(call.idempotencyKey ? { "idempotency-key": call.idempotencyKey } : {}),
            ...(call.delegation ? { "x-ulvia-delegation-ticket": call.delegation.ticket } : {}),
            ...(prepared.contentLength === undefined ? {} : { "content-length": String(prepared.contentLength) }),
        }),
    });
}
