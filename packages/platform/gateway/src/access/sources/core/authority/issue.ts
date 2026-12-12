import { randomBytes } from "node:crypto";
import type {
    SourceDelegationAuthorityOptions,
    SourceDelegationIssue,
    SourceDelegationLease,
} from "../../interfaces/authority";
import { assertSourceScope } from "@bernouy/ulvia-sources/runtime";
import { canonicalizeIJson } from "@bernouy/ulvia-sources/language/protocol";
import { requestId, text, digest } from "cms-gateway/protocol/source/fields";
import { sourceTarget } from "cms-gateway/invocation/sources/core/authorization";
import { delegationActor, delegationDenied, grantedDelegationCapability } from "../validation";
import {
    delegationTime,
    parseSourceDelegationRecord,
    sourceDelegationHash,
    SOURCE_DELEGATION_LIMITS,
} from "../records";
import { sourceDelegationFence } from "./fence";

export async function issueSourceDelegation(
    options: SourceDelegationAuthorityOptions,
    value: SourceDelegationIssue,
): Promise<SourceDelegationLease | null> {
    const route = value.route;
    assertSourceScope(route, options.scope);
    const caller = delegationActor(value.actor);
    const id = requestId(value.requestId);
    const capabilityId = text(value.capabilityId, /^(?=.{1,128}$)[a-z][a-z0-9]*(?:[.-][a-z][a-z0-9]*)*$/u);
    const deadline = delegationTime(value.deadline);
    const createdAt = delegationTime((options.now ?? Date.now)());
    if (deadline <= createdAt || !(await options.routes.isCurrent(route))) {
        return delegationDenied();
    }
    const policy = route.source.release.delegation;
    if (!policy || (!policy.sources.includes("*") && !policy.sources.includes(capabilityId))) {
        return null;
    }
    const [inspected, credential] = await Promise.all([
        options.inspectActor(caller),
        options.credentialFingerprint(route),
    ]);
    if (!inspected || !credential) {
        return delegationDenied();
    }
    const actor = delegationActor(inspected);
    const { authorizationRevision: callerRevision, ...callerIdentity } =
        caller.kind === "anonymous" ? { ...caller, authorizationRevision: undefined } : caller;
    const { authorizationRevision: currentRevision, ...currentIdentity } =
        actor.kind === "anonymous" ? { ...actor, authorizationRevision: undefined } : actor;
    if (
        canonicalizeIJson(callerIdentity) !== canonicalizeIJson(currentIdentity) ||
        (callerRevision !== undefined && callerRevision !== currentRevision)
    ) {
        return delegationDenied();
    }
    const resolved = grantedDelegationCapability(route, capabilityId, actor);
    if (!(await options.authorize(actor, resolved.definition, route))) {
        return delegationDenied();
    }
    const ticket = randomBytes(32).toString("base64url");
    const record = parseSourceDelegationRecord(options.scope, {
        format: "ulvia-source-delegation/v1",
        ...options.scope,
        hash: sourceDelegationHash(ticket),
        requestId: id,
        target: sourceTarget(route),
        owner: resolved.owner,
        capabilityId,
        selectionState: route.selectionState,
        actor,
        credentialFingerprint: digest(credential),
        createdAt,
        expiresAt: Math.min(deadline, createdAt + SOURCE_DELEGATION_LIMITS.rootDeadlineMs),
    });
    const reference = { ...options.scope, hash: record.hash };
    if (!(await options.store.create(record, delegationTime((options.now ?? Date.now)())))) {
        return delegationDenied();
    }
    try {
        await sourceDelegationFence(options, record, route)();
    } catch (error) {
        await options.store.close(reference, id).catch(() => undefined);
        throw error;
    }
    return Object.freeze({
        ticket,
        expiresAt: record.expiresAt,
        assertCurrent: sourceDelegationFence(options, record, route),
    });
}
