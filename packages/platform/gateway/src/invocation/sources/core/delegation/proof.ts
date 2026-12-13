import type { SourceDelegationProof, SourceDelegationLease } from "cms-gateway/access/sources/interfaces/authority";
import { delegationActor } from "cms-gateway/access/sources/core/validation";
import { delegationTime, sourceDelegationHash } from "cms-gateway/access/sources/core/records";
import { parseSourceInvocationActor, parseSourceDelegatedInvocationOrigin } from "cms-gateway/protocol/source/claims";
import { requestId, fields } from "cms-gateway/protocol/source/fields";

/** Host ports may be mutable objects; only captured data and methods survive preparation awaits. */
export function captureDelegationProof(value: SourceDelegationProof): SourceDelegationProof {
    const actor = delegationActor(value.actor);
    const originActor = parseSourceInvocationActor({ ...value.origin, kind: "source" });
    if (
        originActor.kind !== "source" ||
        typeof value.assertCurrent !== "function" ||
        typeof value.consume !== "function"
    ) {
        throw new TypeError("Invalid native delegation proof");
    }
    const { kind: _, ...origin } = originActor;
    const root = parseSourceDelegatedInvocationOrigin({
        ...origin,
        ...fields(value.root, ["requested", "capabilityId"]),
    });
    return Object.freeze({
        actor,
        origin: Object.freeze(origin),
        rootRequestId: requestId(value.rootRequestId),
        root: Object.freeze({ requested: root.requested, capabilityId: root.capabilityId }),
        expiresAt: delegationTime(value.expiresAt),
        target: value.target,
        assertCurrent: value.assertCurrent.bind(value),
        consume: value.consume.bind(value),
    });
}
export function captureDelegationLease(value: SourceDelegationLease): SourceDelegationLease {
    sourceDelegationHash(value.ticket);
    if (typeof value.assertCurrent !== "function") {
        throw new TypeError("Invalid native delegation lease");
    }
    return Object.freeze({
        ticket: value.ticket,
        expiresAt: delegationTime(value.expiresAt),
        assertCurrent: value.assertCurrent.bind(value),
    });
}
