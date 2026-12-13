import type { SourceGatewayDispatch, SourceGatewayTransport } from "@bernouy/cms-gateway/source";
import { SourceHttpTransport } from "@bernouy/cms-gateway/source/http";
import type { SourceHttpTransportOptions } from "@bernouy/cms-gateway/source/http";

/** Extend only the first-byte wait for direct administrator operations. Never renew a lease. */
export function sourceResponseTimeout(request: SourceGatewayDispatch) {
    if (
        request.actor.kind !== "administrator" ||
        request.origin ||
        request.rootRequestId ||
        request.delegation ||
        request.leaseExpiresAt !== undefined ||
        request.sourceId !== request.route.requested.sourceId
    ) {
        return 15_000;
    }
    const { sourceId, capabilityId } = request;
    const publish = sourceId === "ulvia/cms.authoring" && capabilityId === "publish-collection";
    const plan = sourceId === "ulvia/cms.installations" && capabilityId === "plan-collection-upgrade";
    const capture =
        (sourceId === "ulvia/cms.content" &&
            (capabilityId === "pages.capture" || capabilityId === "examples.capture")) ||
        (sourceId === "ulvia/cms.authoring" && capabilityId === "capture-prepared-example");
    // Both operations validate the workflow graph against live Source schemas.
    const workflow = sourceId === "ulvia/cms.workflows";
    const publishWorkflow = workflow && capabilityId === "definitions.publish";
    const validateWorkflow = workflow && capabilityId === "definitions.validate";
    if (!publish && !plan && !capture && !publishWorkflow && !validateWorkflow) {
        return 15_000;
    }
    const behavior = request.route.capabilities.find(({ definition }) => definition.id === capabilityId)?.definition
        .behavior;
    if (behavior?.execution !== "sync" || behavior.effect !== (publish || publishWorkflow ? "command" : "query")) {
        return 15_000;
    }
    return publish ? 120_000 : plan ? 60_000 : 30_000;
}

export function nativeSourceTransport(
    options: Pick<SourceHttpTransportOptions, "network" | "nowSeconds">,
): SourceGatewayTransport {
    const transport = (firstByteTimeoutMs: number) => new SourceHttpTransport({ ...options, firstByteTimeoutMs });
    const transports = {
        15000: transport(15_000),
        30000: transport(30_000),
        60000: transport(60_000),
        120000: transport(120_000),
    };
    return {
        sendForGateway: (request) => transports[sourceResponseTimeout(request)].sendForGateway(request),
    };
}
