import type { SourceAuthorizedInvocation, SourceGatewayOptions, SourceCommandAuditEvent } from "../interfaces/ports";
import { SourceGatewayError } from "../../errors";
import { sourceTarget } from "../authorization";

export async function sourceCommandAudit(
    options: SourceGatewayOptions,
    context: SourceAuthorizedInvocation,
    requestId: string,
    stage: SourceCommandAuditEvent["stage"],
    status?: number,
    errorCode?: string,
) {
    const occurredAt = (options.now ?? (() => new Date().toISOString()))();
    if (!Number.isFinite(Date.parse(occurredAt))) {
        throw new TypeError("Invalid Source audit clock");
    }
    const event: SourceCommandAuditEvent = Object.freeze({
        id: crypto.randomUUID(),
        requestId,
        occurredAt,
        instanceId: context.route.instanceId,
        siteId: context.route.siteId,
        source: sourceTarget(context.route).source,
        requested: context.route.requested,
        owner: context.owner,
        installationId: context.route.selection.installationId,
        capabilityId: context.capability.id,
        actor: context.invocation.actor,
        ...(context.delegation
            ? {
                  origin: Object.freeze({ ...context.delegation.origin, ...context.delegation.root }),
                  rootRequestId: context.delegation.rootRequestId,
              }
            : {}),
        stage,
        ...(status === undefined ? {} : { status }),
        ...(errorCode === undefined ? {} : { errorCode }),
    });
    try {
        if (!options.commandAudit) {
            throw new Error("Source command audit is unavailable");
        }
        await options.commandAudit.append(event);
    } catch (cause) {
        throw new SourceGatewayError(
            stage === "started" || stage === "rejected" ? "transport_failure" : "outcome_unknown",
            "Source command audit could not be recorded",
            { cause, requestId },
        );
    }
}
