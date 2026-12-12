import type { SourceGatewayOptions, SourceAuthorizedInvocation } from "../interfaces/ports";
import type { SourceGatewayInvocation } from "../interfaces/invocation";
import type { SourceGatewayAuthorization } from "../authorization";
import { sourceTarget } from "../authorization";
import { delegationActor } from "cms-gateway/access/sources/core/validation";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { SourceGatewayError } from "../../errors";
import { captureDelegationProof } from "./proof";

/** Restore browser identity only from the scoped authority; the original Source caller stays separate. */
export async function prepareSourceDelegation(
    invocation: SourceGatewayInvocation,
    options: SourceGatewayOptions,
    authorization: SourceGatewayAuthorization,
): Promise<SourceAuthorizedInvocation> {
    if (!invocation.delegationTicket) {
        return authorization.prepare(invocation);
    }
    if (invocation.actor.kind !== "source" || !options.delegations) {
        throw new SourceGatewayError("not_authorized", "Native delegation authority is unavailable");
    }
    const { kind: _, ...origin } = invocation.actor;
    const proof = captureDelegationProof(
        await options.delegations.authorize({
            instanceId: invocation.instanceId,
            siteId: invocation.siteId,
            ticket: invocation.delegationTicket,
            origin,
            sourceId: invocation.sourceId,
            capabilityId: invocation.capabilityId,
        }),
    );
    if (canonicalizeIJson(proof.origin) !== canonicalizeIJson(origin)) {
        throw new SourceGatewayError(
            "not_authorized",
            "Delegation proof belongs to another authenticated Source origin",
        );
    }
    const { delegationTicket: _ticket, ...fields } = invocation;
    const normalized = Object.freeze({ ...fields, actor: delegationActor(proof.actor) });
    const context = await authorization.prepare(normalized);
    if (
        canonicalizeIJson(sourceTarget(context.route)) !== canonicalizeIJson(sourceTarget(proof.target)) ||
        canonicalizeIJson(context.route.selectionState) !== canonicalizeIJson(proof.target.selectionState)
    ) {
        throw new SourceGatewayError("stale_route", "Delegated Source target changed during preparation");
    }
    return Object.freeze({ ...context, delegation: proof });
}
