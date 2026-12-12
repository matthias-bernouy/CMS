import { createHash } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { snapshotRequestContext } from "@bernouy/cms-gateway/protocol";
import type { ProviderCapabilityInvocationContext } from "../dispatch/registry";
import type { ProviderOperationContext } from "./types";
import { executionPrincipal, withoutSourceDelegationLease } from "@bernouy/cms-gateway/provider/server";

/** Compare immutable caller identity independently of input, request leases and presentation preferences. */
export function operationPrincipal(context: ProviderOperationContext, capabilityId: string): string {
    return canonicalizeIJson({
        providerId: context.providerId,
        instanceId: context.invocation?.instanceId ?? null,
        ...executionPrincipal(context, capabilityId),
    });
}

export function snapshotOperationContext(context: ProviderCapabilityInvocationContext): ProviderOperationContext {
    const { http: _http, signal: _signal, binaryBody, ...durable } = withoutSourceDelegationLease(context);
    if (binaryBody) {
        throw new TypeError("Durable operations cannot persist a live binary stream");
    }
    const requestContext = context.http
        ? {
              headers: Object.fromEntries(context.http.headers),
              ...(context.http.resource ? { resource: context.http.resource } : {}),
          }
        : context.requestContext;
    const result = {
        ...durable,
        ...(requestContext ? { requestContext: snapshotRequestContext(requestContext) } : {}),
    };
    return JSON.parse(canonicalizeIJson(result)) as ProviderOperationContext;
}
export function operationDigest(
    input: Readonly<Record<string, unknown>>,
    context: ProviderCapabilityInvocationContext,
): string {
    const headers = context.http ? Object.fromEntries(context.http.headers) : (context.requestContext?.headers ?? {});
    // Presentation and cache preferences do not change a command. Preconditions and custom headers do.
    const executionHeaders = Object.fromEntries(
        Object.entries(headers).filter(
            ([name]) => !["accept", "accept-language", "cache-control", "pragma"].includes(name),
        ),
    );
    const value = { input, headers: executionHeaders };
    return `sha256:${createHash("sha256").update("ulvia-operation-input/v1\0").update(canonicalizeIJson(value)).digest("hex")}`;
}
