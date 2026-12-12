import type { ProviderCapabilityInvocationContext } from "./registry";
import { parseSourceInvocationClaims } from "cms-gateway/protocol/source/claims";

/** Durable intent retains native provenance, never an ephemeral bearer for onward delegation. */
export function withoutSourceDelegationLease(context: ProviderCapabilityInvocationContext) {
    if (!context.sourceInvocation) {
        return context;
    }
    const { delegation: _lease, ...sourceInvocation } = parseSourceInvocationClaims(context.sourceInvocation);
    const { delegation: _executionLease, ...durable } = context;
    return Object.freeze({ ...durable, sourceInvocation: Object.freeze(sourceInvocation) });
}
