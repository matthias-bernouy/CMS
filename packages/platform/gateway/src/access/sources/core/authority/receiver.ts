import type { SourceDelegationAuthorityOptions, SourceDelegationReceiverIntent } from "../../interfaces/authority";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import type { SourceScope } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson, parseStrictJson } from "@bernouy/ulvia-sources/language/protocol";
import { parseSourceDelegatedInvocationOrigin } from "cms-gateway/protocol/source/claims";
import { fields, text } from "cms-gateway/protocol/source/fields";
import { expectedTarget } from "cms-gateway/invocation/sources/core/capture/actor";
import { sourceTarget } from "cms-gateway/invocation/sources/core/authorization";
import { delegationActor, delegationDenied, grantedDelegationCapability, sourceDelegationAllows } from "../validation";

/** Fresh authorization of authenticated/persisted receiver intent, without reviving or consuming a transient ticket. */
export async function assertReceiverDelegationAuthority(
    options: SourceDelegationAuthorityOptions,
    value: SourceDelegationReceiverIntent,
) {
    const row = fields(parseStrictJson(canonicalizeIJson(value, 16), 16_384, 16), [
        "instanceId",
        "siteId",
        "origin",
        "actor",
        "target",
        "capabilityId",
    ]);
    assertSourceScope(row as unknown as SourceScope, options.scope);
    const origin = parseSourceDelegatedInvocationOrigin(row.origin);
    const actor = delegationActor(row.actor);
    const expected = expectedTarget(row.target);
    if (!expected) {
        return delegationDenied();
    }
    const capabilityId = text(row.capabilityId, /^(?=.{1,128}$)[a-z][a-z0-9]*(?:[.-][a-z][a-z0-9]*)*$/u);
    const [root, target] = await Promise.all([
        options.routes.resolve(options.scope, origin.requested.sourceId),
        options.routes.resolve(options.scope, expected.requested.sourceId),
    ]);
    if (
        !root ||
        !target ||
        root.instanceId !== options.scope.instanceId ||
        root.siteId !== options.scope.siteId ||
        target.instanceId !== options.scope.instanceId ||
        target.siteId !== options.scope.siteId ||
        root.selection.installationId !== origin.installationId ||
        canonicalizeIJson(root.installation.installation.approval.source) !== canonicalizeIJson(origin.source) ||
        canonicalizeIJson(root.requested) !== canonicalizeIJson(origin.requested) ||
        canonicalizeIJson(root.selectionState) !== canonicalizeIJson(target.selectionState) ||
        canonicalizeIJson(sourceTarget(target)) !== canonicalizeIJson(expected)
    ) {
        return delegationDenied();
    }
    const from = grantedDelegationCapability(root, origin.capabilityId, actor).definition;
    const to = grantedDelegationCapability(target, capabilityId, actor).definition;
    if (!sourceDelegationAllows(root, from, target, to)) {
        return delegationDenied();
    }
    const grants = await Promise.all([options.authorize(actor, from, root), options.authorize(actor, to, target)]);
    const [inspected, credential, rootCurrent, targetCurrent] = await Promise.all([
        options.inspectActor(actor),
        options.credentialFingerprint(root),
        options.routes.isCurrent(root),
        options.routes.isCurrent(target),
    ]);
    const current = inspected ? delegationActor(inspected) : null;
    const sameActor =
        current &&
        (actor.kind === "anonymous"
            ? current.kind === "anonymous"
            : current.kind === actor.kind &&
              current.subjectId === actor.subjectId &&
              current.authorizationRevision !== undefined &&
              (actor.authorizationRevision === undefined ||
                  current.authorizationRevision === actor.authorizationRevision));
    if (
        !sameActor ||
        !rootCurrent ||
        !targetCurrent ||
        credential !== origin.credentialFingerprint ||
        grants.some((allowed) => allowed !== true)
    ) {
        return delegationDenied();
    }
}
