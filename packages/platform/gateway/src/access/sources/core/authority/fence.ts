import type { SourceDelegationAuthorityOptions } from "../../interfaces/authority";
import type { SourceDelegationRecord } from "../../interfaces/delegation";
import type { SourceGatewayRoute } from "cms-gateway/invocation/sources/interfaces";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { delegationTime, parseSourceDelegationRecord } from "../records";
import {
    delegationActor,
    delegationDenied,
    grantedDelegationCapability,
    matchesDelegationRoot,
    sourceDelegationAllows,
} from "../validation";

/** Recheck only this local proof's immutable roots and current mutable authority. */
export function sourceDelegationFence(
    options: SourceDelegationAuthorityOptions,
    record: SourceDelegationRecord,
    root: SourceGatewayRoute,
    target?: SourceGatewayRoute,
    targetCapabilityId?: string,
) {
    const reference = { instanceId: record.instanceId, siteId: record.siteId, hash: record.hash };
    const encoded = canonicalizeIJson(record);
    return async () => {
        const now = delegationTime((options.now ?? Date.now)());
        if (
            now < record.createdAt ||
            now >= record.expiresAt ||
            !matchesDelegationRoot(record, root) ||
            (target && canonicalizeIJson(target.selectionState) !== canonicalizeIJson(record.selectionState))
        ) {
            return delegationDenied();
        }
        const from = grantedDelegationCapability(root, record.capabilityId, record.actor).definition;
        const to = target
            ? grantedDelegationCapability(target, targetCapabilityId!, record.actor).definition
            : undefined;
        if (target && (!to || !sourceDelegationAllows(root, from, target, to))) {
            return delegationDenied();
        }
        const grants = await Promise.all([
            options.authorize(record.actor, from, root),
            ...(target && to ? [options.authorize(record.actor, to, target)] : []),
        ]);
        const [alive, inspected, credential, rootCurrent, targetCurrent] = await Promise.all([
            options.store.get(reference, now),
            options.inspectActor(record.actor),
            options.credentialFingerprint(root),
            options.routes.isCurrent(root),
            target ? options.routes.isCurrent(target) : Promise.resolve(true),
        ]);
        if (
            !alive ||
            !inspected ||
            !rootCurrent ||
            !targetCurrent ||
            credential !== record.credentialFingerprint ||
            canonicalizeIJson(delegationActor(inspected)) !== canonicalizeIJson(record.actor) ||
            canonicalizeIJson(parseSourceDelegationRecord(options.scope, alive)) !== encoded
        ) {
            return delegationDenied();
        }
        const finished = delegationTime((options.now ?? Date.now)());
        if (grants.some((value) => !value) || finished < record.createdAt || finished >= record.expiresAt) {
            return delegationDenied();
        }
    };
}
