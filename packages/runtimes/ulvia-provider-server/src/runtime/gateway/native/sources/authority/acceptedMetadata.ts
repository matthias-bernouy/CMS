import { createHash } from "node:crypto";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import type { SourceInvocationClaims } from "@bernouy/cms-gateway/source/protocol";

type Provenance = Pick<
    SourceInvocationClaims,
    "trace" | "eventCausation" | "origin" | "rootRequestId" | "connectionId" | "delegation"
>;
/** Transport lease rounding is independent; bind every accepted provenance coordinate and the opaque ticket identity. */
export function acceptedSourceProvenance(value: Provenance) {
    return {
        ...(value.trace ? { trace: value.trace } : {}),
        ...(value.eventCausation ? { eventCausation: value.eventCausation } : {}),
        ...(value.origin ? { origin: value.origin } : {}),
        ...(value.rootRequestId ? { rootRequestId: value.rootRequestId } : {}),
        ...(value.connectionId ? { connectionId: value.connectionId } : {}),
        ...(value.delegation ? { delegationTicket: value.delegation.ticket } : {}),
    };
}
export function acceptedSourceSignature(value: unknown) {
    return createHash("sha256")
        .update("ulvia-native-core-acceptance/v1\0")
        .update(canonicalizeIJson(value, 16))
        .digest("hex");
}
